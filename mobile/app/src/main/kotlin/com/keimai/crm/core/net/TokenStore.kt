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
 *
 * ★ CH-32（OPPO 真机闪退修复）：Keystore 不仅在**初始化**时可能抛错，在**读写**时同样
 *   可能抛 SecurityException / GeneralSecurityException（部分国产 ROM 锁屏后 Keystore
 *   不可用）。原实现只在 createPrefs 处 try-catch，读写路径裸奔 ⇒ 登录成功后
 *   saveSession/fetchNonce 抛非 IOException，协程崩溃闪退。现所有 prefs 读写统一走
 *   safeRead / safeWrite，任何 Throwable 都退化为内存态，绝不外泄。
 */
@Singleton
class TokenStore @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    private val prefs: SharedPreferences? = createPrefs(context)

    /** 内存兜底：Keystore 读写失败时，签名材料 / 服务器地址仍可在本次进程内正常工作。 */
    private val memory = mutableMapOf<String, String>()

    private val _session = MutableStateFlow<Session?>(loadSession())
    val session: StateFlow<Session?> = _session.asStateFlow()

    val accessToken: String? get() = _session.value?.accessToken
    val refreshToken: String? get() = _session.value?.refreshToken
    val userId: Long? get() = _session.value?.userId
    val account: String get() = _session.value?.account.orEmpty()
    val role: String get() = _session.value?.role.orEmpty()
    val isLoggedIn: Boolean get() = _session.value != null

    // ---------------------------------------------------------------- 安全 prefs 访问

    private fun safeRead(key: String): String? {
        memory[key]?.let { return it }
        val p = prefs ?: return null
        return try {
            p.getString(key, null)
        } catch (error: Throwable) {
            Log.w(TAG, "prefs read failed: ${error.javaClass.simpleName} ${error.message}")
            null
        }
    }

    private fun safeWrite(key: String, value: String?) {
        if (value === null) memory.remove(key) else memory[key] = value
        val p = prefs ?: return
        try {
            val editor = p.edit()
            if (value === null) editor.remove(key) else editor.putString(key, value)
            editor.apply()
        } catch (error: Throwable) {
            Log.w(TAG, "prefs write failed: ${error.javaClass.simpleName} ${error.message}")
        }
    }

    private fun safeWriteLong(key: String, value: Long) {
        val p = prefs ?: return
        try {
            p.edit().putLong(key, value).apply()
        } catch (error: Throwable) {
            Log.w(TAG, "prefs writeLong failed: ${error.javaClass.simpleName} ${error.message}")
        }
    }

    private fun safeRemove(vararg keys: String) {
        keys.forEach { memory.remove(it) }
        val p = prefs ?: return
        try {
            val editor = p.edit()
            keys.forEach { editor.remove(it) }
            editor.apply()
        } catch (error: Throwable) {
            Log.w(TAG, "prefs remove failed: ${error.javaClass.simpleName} ${error.message}")
        }
    }

    // ---------------------------------------------------------------- 会话

    fun saveSession(login: LoginResponse) {
        val next = Session(
            accessToken = login.accessToken,
            refreshToken = login.refreshToken,
            userId = login.user.id,
            account = login.user.account,
            role = login.user.role,
        )
        // 内存态先落地 —— 即使 Keystore 写失败，本次进程登录依然成功。
        _session.value = next
        safeWrite(KEY_ACCESS, next.accessToken)
        safeWrite(KEY_REFRESH, next.refreshToken)
        safeWriteLong(KEY_USER_ID, next.userId)
        safeWrite(KEY_ACCOUNT, next.account)
        safeWrite(KEY_ROLE, next.role)
    }

    fun clearSession() {
        _session.value = null
        safeRemove(
            KEY_ACCESS, KEY_REFRESH, KEY_USER_ID, KEY_ACCOUNT, KEY_ROLE,
            KEY_NONCE, KEY_SALT,
        )
    }

    private fun loadSession(): Session? {
        val access = safeRead(KEY_ACCESS) ?: return null
        val refresh = safeRead(KEY_REFRESH) ?: return null
        val userId = try {
            prefs?.getLong(KEY_USER_ID, 0L) ?: 0L
        } catch (error: Throwable) {
            Log.w(TAG, "prefs getLong failed: ${error.javaClass.simpleName}")
            0L
        }
        return Session(
            accessToken = access,
            refreshToken = refresh,
            userId = userId,
            account = safeRead(KEY_ACCOUNT).orEmpty(),
            role = safeRead(KEY_ROLE).orEmpty(),
        )
    }

    // ---------------------------------------------------------------- 报文签名材料

    /** /auth/nonce 下发的一次性签名 nonce；刷新 Token 时轮换。 */
    var signNonce: String?
        get() = safeRead(KEY_NONCE)
        set(value) { safeWrite(KEY_NONCE, value) }

    /** 会话盐；服务端下发优先，缺省按约定派生（见 issues/007）。 */
    var sessionSalt: String?
        get() = safeRead(KEY_SALT)
        set(value) { safeWrite(KEY_SALT, value) }

    // ---------------------------------------------------------------- CH-56 记住账号密码

    /** 是否记住账号密码；默认开启，仅手动退出登录时保留以便下次一键登录。 */
    var rememberCredentials: Boolean
        get() = safeRead(KEY_REMEMBER)?.toBooleanStrictOrNull() ?: true
        set(value) { safeWrite(KEY_REMEMBER, value.toString()) }

    var rememberedAccount: String?
        get() = safeRead(KEY_REMEMBERED_ACCOUNT)
        set(value) { safeWrite(KEY_REMEMBERED_ACCOUNT, value) }

    var rememberedPassword: String?
        get() = safeRead(KEY_REMEMBERED_PASSWORD)
        set(value) { safeWrite(KEY_REMEMBERED_PASSWORD, value) }

    fun saveRememberedCredentials(account: String, password: String) {
        rememberCredentials = true
        rememberedAccount = account
        rememberedPassword = password
    }

    fun clearRememberedCredentials() {
        safeRemove(KEY_REMEMBERED_ACCOUNT, KEY_REMEMBERED_PASSWORD)
    }

    // ---------------------------------------------------------------- 端侧配置

    /** 服务器地址，只存 origin（scheme://host[:port]），不含 /api/v1。 */
    var baseUrl: String
        get() = safeRead(KEY_BASE_URL) ?: normalizeBaseUrl(BuildConfig.API_BASE_URL)
        set(value) { safeWrite(KEY_BASE_URL, normalizeBaseUrl(value)) }

    /** 设备号：优先 ANDROID_ID，异常时退化为持久化随机 UUID；长度恒 ≤ 64。 */
    val deviceId: String by lazy {
        val fromSystem = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull()
        if (!fromSystem.isNullOrBlank() && fromSystem.length <= 64) {
            fromSystem
        } else {
            val cached = safeRead(KEY_DEVICE_ID)
            if (!cached.isNullOrBlank()) {
                cached
            } else {
                val generated = "km-${UUID.randomUUID()}".take(64)
                safeWrite(KEY_DEVICE_ID, generated)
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
    } catch (error: Throwable) {
        // ★ 用 Throwable 而非 Exception：部分 ROM 的 Tink/Keystore 会抛 AssertionError。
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
        private const val KEY_REMEMBER = "remember_credentials"
        private const val KEY_REMEMBERED_ACCOUNT = "remembered_account"
        private const val KEY_REMEMBERED_PASSWORD = "remembered_password"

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
