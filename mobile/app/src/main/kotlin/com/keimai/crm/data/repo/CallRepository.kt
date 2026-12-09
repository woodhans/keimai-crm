package com.keimai.crm.data.repo

import com.keimai.crm.core.config.AppConfig
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.CallReportRequest
import com.keimai.crm.core.net.CallReportResponse
import com.keimai.crm.core.net.CallSessionDto
import com.keimai.crm.core.net.CallTokenRequest
import com.keimai.crm.core.net.CallTokenResponse
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.callApi
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class CallRepository @Inject constructor(
    private val api: ApiService,
    private val store: TokenStore,
) {

    /** 拨打前签发令牌：服务端返回明文号码与权威 phoneHash、阈值快照。 */
    suspend fun issueToken(customerId: Long): ApiResult<CallTokenResponse> = callApi {
        api.callToken(
            CallTokenRequest(
                customerId = customerId,
                appVersion = AppConfig.appVersion,
                deviceId = store.deviceId,
                clientRequestId = UUID.randomUUID().toString(),
            ),
        )
    }

    suspend fun report(request: CallReportRequest): ApiResult<CallReportResponse> =
        callApi { api.callReport(request) }

    /** 通话记录列表：SALES 由服务端强制收窄为本人。 */
    suspend fun list(belongMonth: String? = null, limit: Int? = 100): ApiResult<List<CallSessionDto>> =
        callApi { api.calls(belongMonth = belongMonth, limit = limit) }
}
