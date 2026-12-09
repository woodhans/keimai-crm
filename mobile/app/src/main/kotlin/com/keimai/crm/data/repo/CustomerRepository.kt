package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.CustomerActionDto
import com.keimai.crm.core.net.CustomerClaimRequest
import com.keimai.crm.core.net.CustomerDetailDto
import com.keimai.crm.core.net.CustomerListItemDto
import com.keimai.crm.core.net.TrajectoryDto
import com.keimai.crm.core.net.callApi
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 客户数据。
 *
 * 列表/详情**永远脱敏**；SALES 拨号码走 /calls/token 一次性下发，不从客户接口取明文。
 */
@Singleton
class CustomerRepository @Inject constructor(
    private val api: ApiService,
) {

    suspend fun myCustomers(page: Int = 1, pageSize: Int = 50): ApiResult<List<CustomerListItemDto>> =
        callApi { api.customers(page = page, pageSize = pageSize) }

    suspend fun pool(page: Int = 1, pageSize: Int = 50): ApiResult<List<CustomerListItemDto>> =
        callApi { api.pool(page = page, pageSize = pageSize) }

    suspend fun detail(customerId: Long): ApiResult<CustomerDetailDto> =
        callApi { api.customerDetail(customerId) }

    suspend fun trajectory(customerId: Long): ApiResult<List<TrajectoryDto>> =
        callApi { api.trajectory(customerId) }

    /** 抢领必须回传列表里的 version（乐观锁），否则 40910。 */
    suspend fun claim(customerId: Long, version: Int): ApiResult<CustomerActionDto> =
        callApi { api.claim(customerId, CustomerClaimRequest(version)) }
}
