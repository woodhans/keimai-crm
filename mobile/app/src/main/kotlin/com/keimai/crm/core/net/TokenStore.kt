package com.keimai.crm.core.net

import android.content.Context
import android.content.SharedPreferences
import android.provider.Settings
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.keimai.crm.BuildConfig
import com.keimai.crm.core.config.AppConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/** 当前登录会话。accessToken 过期由 OkHttp Authenticator 自动刷新。 */
data class Session(
    val accessToken: String,
    val refreshToken: String,
    val userId: Long,
    val account: String,
    val role: String,
)

/**
 * 会话与端侧配置存储。
 *
 * 落盘走 EncryptedSharedPreferences（Android Keystore 包裹）。若设备 Keystore 异常导致
 * 初始化失败，**不回退明文存储**，改为仅内存保存会话——用户每次冷启动需重新登录，
 * 安全性优先于便利性。
 */
@Singleton
class TokenStore @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    private val prefs: SharedPreferences? = createPrefs(context)

    private val _session = MutableStateFlow<Session?>(loadSession())
    val session: StateFlow<Session?> = _session.asStateFlow()

    val accessToken: String? get() = _session.value?.accessToken
    val refreshToken: String? get() = _session.value?.refreshToken
    val userId: Long? get() = _session.value?.userId
    val account: String get() = _session.value?.account.orEmpty()
    val role: String get() = _session.value?.role.orEmpty()
    val isLoggedIn: Boolean get() = _session.value != null

    // ---------------------------------------------------------------- 会话

    fun saveSession(login: LoginResponse) {
        val next = Session(
            accessToken = login.accessToken,
            refreshToken = login.refreshToken,
            userId = login.user.id,
            account = login.user.account,
            role = login.user.role,
        )
        _session.value = next
        prefs?.edit()
            ?.putString(KEY_ACCESS, next.accessToken)
            ?.putString(KEY_REFRESH, next.refreshToken)
            ?.putLong(KEY_USER_ID, next.userId)
            ?.putString(KEY_ACCOUNT, next.account)
            ?.putString(KEY_ROLE, next.role)
            ?.apply()
    }

    fun clearSession() {
        _session.value = null
        prefs?.edit()
            ?.remove(KEY_ACCESS)
            ?.remove(KEY_REFRESH)
            ?.remove(KEY_USER_ID)
            ?.remove(KEY_ACCOUNT)
            ?.remove(KEY_ROLE)
            ?.remove(KEY_NONCE)
            ?.remove(KEY_SALT)
            ?.apply()
    }

    private fun loadSession(): Session? {
        val p = prefs ?: return null
        val access = p.getString(KEY_ACCESS, null) ?: return null
        val refresh = p.getString(KEY_REFRESH, null) ?: return null
        return Session(
            accessToken = access,
            refreshToken = refresh,
            userId = p.getLong(KEY_USER_ID, 0L),
            account = p.getString(KEY_ACCOUNT, "").orEmpty(),
            role = p.getString(KEY_ROLE, "").orEmpty(),
        )
    }

    // ---------------------------------------------------------------- 报文签名材料

    /** /auth/nonce 下发的一次性签名 nonce；刷新 Token 时轮换。 */
    var signNonce: String?
        get() = prefs?.getString(KEY_NONCE, null)
        set(value) {
            prefs?.edit()?.putString(KEY_NONCE, value)?.apply()
        }

    /** 会话盐；服务端下发优先，缺省按约定派生（见 issues/007）。 */
    var sessionSalt: String?
        get() = prefs?.getString(KEY_SALT, null)
        set(value) {
            prefs?.edit()?.putString(KEY_SALT, value)?.apply()
        }

    // ---------------------------------------------------------------- 端侧配置

    /** 服务器地址，只存 origin（scheme://host[:port]），不含 /api/v1。 */
    var baseUrl: String
        get() = prefs?.getString(KEY_BASE_URL, null) ?: normalizeBaseUrl(BuildConfig.API_BASE_URL)
        set(value) {
            prefs?.edit()?.putString(KEY_BASE_URL, normalizeBaseUrl(value))?.apply()
        }

    /** 设备号：优先 ANDROID_ID，异常时退化为持久化随机 UUID；长度恒 ≤ 64。 */
    val deviceId: String by lazy {
        val fromSystem = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull()
        if (!fromSystem.isNullOrBlank() && fromSystem.length <= 64) {
            fromSystem
        } else {
            val p = prefs
            val cached = p?.getString(KEY_DEVICE_ID, null)
            if (!cached.isNullOrBlank()) {
                cached
            } else {
                val generated = "km-${UUID.randomUUID()}".take(64)
                p?.edit()?.putString(KEY_DEVICE_ID, generated)?.apply()
                generated
            }
        }
    }

    private fun createPrefs(context: Context): SharedPreferences? = try {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (error: Exception) {
        Log.e(TAG, "EncryptedSharedPreferences 初始化失败，会话改为仅内存保存", error)
        null
    }

    companion object {
        private const val TAG = "TokenStore"
        private const val FILE_NAME = "km_session"
        private const val KEY_ACCESS = "access_token"
        private const val KEY_REFRESH = "refresh_token"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_ACCOUNT = "account"
        private const val KEY_ROLE = "role"
        private const val KEY_NONCE = "sign_nonce"
        private const val KEY_SALT = "session_salt"
        private const val KEY_BASE_URL = "base_url"
        private const val KEY_DEVICE_ID = "device_id"

        /**
         * 规范化服务器地址：补 http://、去掉尾部斜杠与 /api/v1 后缀。
         * 端侧所有请求统一由 BaseUrlInterceptor 拼 origin + /api/v1/...。
         */
        fun normalizeBaseUrl(raw: String): String {
            var value = raw.trim().trimEnd('/')
            if (value.isEmpty()) return value
            if (!value.startsWith("http://") && !value.startsWith("https://")) {
                value = "http://$value"
            }
            val prefix = AppConfig.API_PREFIX
            if (value.endsWith(prefix)) {
                value = value.removeSuffix(prefix).trimEnd('/')
            }
            return value
        }
    }
}
