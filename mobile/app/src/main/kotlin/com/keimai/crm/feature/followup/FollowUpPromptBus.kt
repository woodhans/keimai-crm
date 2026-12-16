package com.keimai.crm.feature.followup

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import javax.inject.Inject
import javax.inject.Singleton

/** 有效通话上报成功后触发的「有效沟通登记」请求（在线与离线补传共用）。 */
data class FollowUpPrompt(
    val callSessionId: Long,
    val customerId: Long?,
    val dialAt: String,
)

@Singleton
class FollowUpPromptBus @Inject constructor() {
    private val _prompts = MutableSharedFlow<FollowUpPrompt>(extraBufferCapacity = 16)
    val prompts: SharedFlow<FollowUpPrompt> = _prompts.asSharedFlow()

    fun emit(prompt: FollowUpPrompt) {
        _prompts.tryEmit(prompt)
    }
}
