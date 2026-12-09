package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.EffectiveThresholdDto
import com.keimai.crm.core.net.PerformanceResultDto
import com.keimai.crm.core.net.callApi
import com.keimai.crm.core.net.callApiNullable
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class PerformanceRepository @Inject constructor(
    private val api: ApiService,
) {

    /** 本人当月结算；尚无结算行时服务端返回 null。 */
    suspend fun my(month: String? = null): ApiResult<PerformanceResultDto?> =
        callApiNullable { api.myPerformance(month) }

    suspend fun effectiveThreshold(customerId: Long? = null): ApiResult<EffectiveThresholdDto> =
        callApi { api.effectiveThreshold(customerId) }
}
