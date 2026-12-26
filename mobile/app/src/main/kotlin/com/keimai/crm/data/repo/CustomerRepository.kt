package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.CustomerActionDto
import com.keimai.crm.core.net.CustomerClaimRequest
import com.keimai.crm.core.net.CustomerDetailDto
import com.keimai.crm.core.net.CustomerPageDto
import com.keimai.crm.core.net.IndustryListDto
import com.keimai.crm.core.net.TrajectoryDto
import com.keimai.crm.core.net.callApi
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 客户数据。
 *
 * 列表/详情**永远脱敏**；SALES 拨号码走 /calls/token 一次性下发，不从客户接口取明文。
 */
/** V2.2 列表筛选；空字符串由 ViewModel 过滤成 null。 */
data class CustomerFilters(
    val keyword: String? = null,
    val registeredAddress: String? = null,
    val industry: String? = null,
)

@Singleton
class CustomerRepository @Inject constructor(
    private val api: ApiService,
) {

    suspend fun myCustomers(
        page: Int = 1,
        pageSize: Int = 50,
        filters: CustomerFilters = CustomerFilters(),
    ): ApiResult<CustomerPageDto> = callApi {
        api.customers(
            page = page,
            pageSize = pageSize,
            keyword = filters.keyword,
            registeredAddress = filters.registeredAddress,
            industry = filters.industry,
        )
    }

    suspend fun pool(
        page: Int = 1,
        pageSize: Int = 50,
        filters: CustomerFilters = CustomerFilters(),
    ): ApiResult<CustomerPageDto> = callApi {
        api.pool(
            page = page,
            pageSize = pageSize,
            keyword = filters.keyword,
            registeredAddress = filters.registeredAddress,
            industry = filters.industry,
        )
    }

    suspend fun detail(customerId: Long): ApiResult<CustomerDetailDto> =
        callApi { api.customerDetail(customerId) }

    suspend fun trajectory(customerId: Long): ApiResult<List<TrajectoryDto>> =
        callApi { api.trajectory(customerId) }

    /** 抢领必须回传列表里的 version（乐观锁），否则 40910。 */
    suspend fun claim(customerId: Long, version: Int): ApiResult<CustomerActionDto> =
        callApi { api.claim(customerId, CustomerClaimRequest(version)) }

    /** CH-51：所属行业去重下拉列表。 */
    suspend fun industries(): ApiResult<IndustryListDto> = callApi { api.industries() }
}
