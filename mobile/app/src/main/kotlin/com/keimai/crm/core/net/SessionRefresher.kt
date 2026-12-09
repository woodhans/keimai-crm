package com.keimai.crm.core.net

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
) {

    private val client = OkHttpClient.Builder().build()
    private val mutex = Mutex()

    /** 返回 true 表示已拿到新的 access token；刷新令牌失效时清空会话，让 UI 退回登录页。 */
    suspend fun refresh(): Boolean = mutex.withLock {
        val refreshToken = store.refreshToken ?: return@withLock false
        // 显式传 serializer：reified 的 encodeToString(value) 在本工程可见性下不成立。
        val body = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(refreshToken))
            .toRequestBody(JSON_MEDIA)
        val request = Request.Builder()
            .url("${store.baseUrl}${AppConfig.API_PREFIX}/auth/refresh")
            .post(body)
            .build()

        val refreshed = try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    if (response.code == 401) store.clearSession()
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
                        envelope.code == ErrorCodes.UNAUTHORIZED -> {
                            store.clearSession()
                            false
                        }
                        else -> false
                    }
                }
            }
        } catch (error: IOException) {
            Log.w(TAG, "refresh failed: ${error.message}")
            false
        }

        if (refreshed) fetchNonce()
        refreshed
    }

    /** 拉取一次性签名 nonce（@Public，无需鉴权）。失败不阻断主链路。 */
    suspend fun fetchNonce(): Boolean = mutex.withLock {
        val request = Request.Builder()
            .url("${store.baseUrl}${AppConfig.API_PREFIX}/auth/nonce")
            .get()
            .build()
        try {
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
        }
    }

    private companion object {
        const val TAG = "SessionRefresher"
        val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}
