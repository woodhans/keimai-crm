package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.LoginRequest
import com.keimai.crm.core.net.SessionRefresher
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.callApi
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
        val result = callApi { api.login(LoginRequest(account.trim(), password)) }
        return when (result) {
            is ApiResult.Success -> {
                store.saveSession(result.data)
                refresher.fetchNonce()
                ApiResult.Success(Unit)
            }
            is ApiResult.BizError -> result
            is ApiResult.NetworkError -> result
        }
    }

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
