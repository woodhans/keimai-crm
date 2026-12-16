package com.keimai.crm.data.repo

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.FollowUpCreateRequest
import com.keimai.crm.core.net.FollowUpItem
import com.keimai.crm.core.net.TagDictionaryItem
import com.keimai.crm.core.net.callApi
import javax.inject.Inject
import javax.inject.Singleton

/** 有效沟通登记：标签字典（后端已过滤逻辑删除）+ 跟进创建（uk_call 幂等）。 */
@Singleton
class FollowUpRepository @Inject constructor(private val api: ApiService) {

    /** enabled=1 的字典项才允许新打；历史标签不受停用影响（后端口径）。 */
    suspend fun dictionary(): ApiResult<List<TagDictionaryItem>> = callApi {
        api.tagDictionary()
    }

    suspend fun create(body: FollowUpCreateRequest): ApiResult<FollowUpItem> = callApi {
        api.createFollowUp(body)
    }

    /** 用于判断某通通话是否已登记，避免重复弹屏。 */
    suspend fun byCustomer(customerId: Long): ApiResult<List<FollowUpItem>> = callApi {
        api.followUps(customerId = customerId)
    }
}
