package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.LoginRequest
import com.keimai.crm.core.net.ProfileDto
import com.keimai.crm.core.net.SessionRefresher
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.callApi
import com.keimai.crm.core.net.callApiNoRecovery
import com.keimai.crm.core.net.callApiNullable
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepository @Inject constructor(
    private val api: ApiService,
    private val store: TokenStore,
    private val refresher: SessionRefresher,
) {

    /** 登录成功后立即拉取一次性签名 nonce（服务端要求登录后下发、刷新时轮换）。 */
    suspend fun login(account: String, password: String): ApiResult<Unit> {
        val result = callApiNoRecovery { api.login(LoginRequest(account.trim(), password)) }
        return when (result) {
            is ApiResult.Success -> {
                // ★ CH-32：会话落盘与 nonce 拉取都不得阻断登录主链路。
                //   TokenStore 内部已做 Keystore 兜底，这里再包一层 runCatching 防御。
                runCatching { store.saveSession(result.data) }
                    .onFailure { android.util.Log.w("AuthRepository", "saveSession failed: ${it.message}") }
                runCatching { refresher.fetchNonce() }
                    .onFailure { android.util.Log.w("AuthRepository", "fetchNonce failed: ${it.message}") }
                ApiResult.Success(Unit)
            }
            is ApiResult.BizError -> result
            is ApiResult.NetworkError -> result
        }
    }

    /** CH-50：拉取个人信息（含主卡/副卡绑定号码）。 */
    suspend fun profile(): ApiResult<ProfileDto> = callApi { api.me() }

    /** 登出：服务端拉黑 tokenId；无论服务端是否成功，本地会话都要清。 */
    suspend fun logout(): ApiResult<Unit> {
        val result = callApiNullable { api.logout() }
        store.clearSession()
        return when (result) {
            is ApiResult.Success -> ApiResult.Success(Unit)
            is ApiResult.BizError -> ApiResult.Success(Unit)
            is ApiResult.NetworkError -> ApiResult.Success(Unit)
        }
    }
}
