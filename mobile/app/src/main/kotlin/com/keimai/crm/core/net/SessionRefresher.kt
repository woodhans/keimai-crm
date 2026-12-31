package com.keimai.crm.core.net

import android.util.Base64
import android.util.Log
import com.keimai.crm.core.config.AppConfig
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import javax.inject.Inject
import javax.inject.Provider
import javax.inject.Singleton

/**
 * access token 过期时的刷新通道。
 *
 * 刻意使用**独立的 OkHttpClient**（不挂 Authenticator），避免刷新请求自身再次触发 401 递归。
 * 刷新成功后按设计轮换签名 nonce。
 */
@Singleton
class SessionRefresher @Inject constructor(
    private val store: TokenStore,
    private val json: Json,
    // Lazy 打破 DI 环：ApiService → OkHttpClient → TokenAuthenticator → SessionRefresher。
    private val api: Provider<ApiService>,
) {

    private val client = OkHttpClient.Builder().build()
    private val mutex = Mutex()

    /**
     * CH-56：长效保活——距 access token 过期不足 10 分钟时主动旋转续期。
     * 不因刷新失败清会话，只有手动退出登录才失效。
     */
    suspend fun ensureFresh(force: Boolean = false): Boolean {
        if (store.accessToken == null) return false
        if (!force && accessTokenExpiryMs(store.accessToken) > System.currentTimeMillis() + 10 * 60 * 1000L) {
            return true
        }
        return refresh()
    }

    /** CH-67：刷新失败时用加密记住的账号密码静默重登，保证手动退出前登录态永不失效。 */
    private suspend fun silentRelogin(): Boolean {
        if (!store.rememberCredentials) return false
        val account = store.rememberedAccount ?: return false
        val password = store.rememberedPassword ?: return false
        return try {
            val envelope = api.get().login(LoginRequest(account.trim(), password))
            if (envelope.code == ErrorCodes.OK && envelope.data != null) {
                store.saveSession(envelope.data)
                fetchNonce()
                Log.i(TAG, "silent relogin succeeded for ${envelope.data.user.account}")
                true
            } else {
                false
            }
        } catch (error: Throwable) {
            Log.w(TAG, "silent relogin failed: ${error.javaClass.simpleName} ${error.message}")
            false
        }
    }

    /** access JWT 的 exp（毫秒）；解析失败返回 0，触发保守刷新。 */
    private fun accessTokenExpiryMs(token: String?): Long {
        if (token == null) return 0L
        val parts = token.split('.')
        if (parts.size < 2) return 0L
        return runCatching {
            val payload = String(
                Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING),
                Charsets.UTF_8,
            )
            val match = Regex("\"exp\"\\s*:\\s*(\\d+)").find(payload) ?: return@runCatching 0L
            match.groupValues[1].toLong() * 1000L
        }.getOrDefault(0L)
    }

    /** 返回 true 表示已拿到新的 access token；刷新失败保留会话，不自动登出。 */
    suspend fun refresh(): Boolean = mutex.withLock {
        val refreshToken = store.refreshToken ?: return@withLock false
        val refreshed = try {
            // ★ CH-32：URL 构造（含 baseUrl 的 Keystore 读取）与序列化都放进 try。
            // 显式传 serializer：reified 的 encodeToString(value) 在本工程可见性下不成立。
            val body = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(refreshToken))
                .toRequestBody(JSON_MEDIA)
            val request = Request.Builder()
                .url("${store.baseUrl}${AppConfig.API_PREFIX}/auth/refresh")
                .post(body)
                .build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    false
                } else {
                    val envelope = json.decodeFromString<ApiEnvelope<LoginResponse>>(
                        response.body?.string().orEmpty(),
                    )
                    val data = envelope.data
                    when {
                        envelope.code == ErrorCodes.OK && data != null -> {
                            store.saveSession(data)
                            true
                        }
                        envelope.code == ErrorCodes.UNAUTHORIZED -> false
                        else -> false
                    }
                }
            }
        } catch (error: IOException) {
            Log.w(TAG, "refresh failed: ${error.message}")
            false
        } catch (error: Throwable) {
            // ★ CH-32：任意非 IO 异常（Keystore / 序列化）都按刷新失败处理，绝不外泄。
            Log.w(TAG, "refresh failed (non-IO): ${error.javaClass.simpleName} ${error.message}")
            false
        }

        if (refreshed) {
            fetchNonce()
            true
        } else {
            silentRelogin()
        }
    }

    /** 拉取一次性签名 nonce（@Public，无需鉴权）。失败不阻断主链路。 */
    suspend fun fetchNonce(): Boolean = mutex.withLock {
        try {
            // ★ CH-32：baseUrl 读取（含 Keystore 解密）必须放进 try —— 原实现在 try 外求值，
            //   OPPO Keystore 异常会抛非 IOException 直接崩掉登录协程。
            val request = Request.Builder()
                .url("${store.baseUrl}${AppConfig.API_PREFIX}/auth/nonce")
                .get()
                .build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@withLock false
                val envelope = json.decodeFromString<ApiEnvelope<NonceResponse>>(
                    response.body?.string().orEmpty(),
                )
                val data = envelope.data ?: return@withLock false
                store.signNonce = data.nonce
                store.sessionSalt = data.sessionSalt ?: store.sessionSalt
                true
            }
        } catch (error: IOException) {
            Log.w(TAG, "nonce fetch failed: ${error.message}")
            false
        } catch (error: Throwable) {
            // ★ CH-32：Keystore / 序列化等任意异常都不得阻断登录主链路。
            Log.w(TAG, "nonce fetch failed (non-IO): ${error.javaClass.simpleName} ${error.message}")
            false
        }
    }

    private companion object {
        const val TAG = "SessionRefresher"
        val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}
