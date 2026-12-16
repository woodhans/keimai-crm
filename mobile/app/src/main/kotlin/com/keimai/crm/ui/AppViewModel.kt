package com.keimai.crm.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.Session
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.data.repo.AuthRepository
import com.keimai.crm.feature.call.CallCoordinator
import com.keimai.crm.feature.call.CallUiState
import com.keimai.crm.feature.followup.FollowUpPromptBus
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * App 级状态：会话守卫、通话状态条、待补传条数、全局错误提示。
 *
 * 拨号入口收敛在这里，页面只负责把 customerId 交出来。
 */
@HiltViewModel
class AppViewModel @Inject constructor(
    private val store: TokenStore,
    private val auth: AuthRepository,
    private val coordinator: CallCoordinator,
    followUpBus: FollowUpPromptBus,
) : ViewModel() {

    /** 有效通话上报成功后由 Worker 发出，UI 弹「有效沟通登记」。 */
    val followUpPrompts: SharedFlow<com.keimai.crm.feature.followup.FollowUpPrompt> =
        followUpBus.prompts

    val session: StateFlow<Session?> = store.session

    val callState: StateFlow<CallUiState> = coordinator.state

    val pendingCount: StateFlow<Int> = coordinator.pendingCount
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    init {
        // 冷启动回补：上次进程被杀时留下的在途会话，重新读一次系统通话记录补上报。
        if (store.isLoggedIn) {
            viewModelScope.launch { coordinator.recoverOpenSessions() }
        }
    }

    fun onAppResumed() = coordinator.onAppResumed()

    fun dismissCallState() = coordinator.dismiss()

    fun clearMessage() {
        _message.value = null
    }

    fun dial(
        customerId: Long,
        customerName: String,
        phone: String? = null,
        phoneIndex: Int? = null,
    ) {
        viewModelScope.launch {
            when (val result = coordinator.dial(customerId, customerName, phone, phoneIndex)) {
                is ApiResult.Success -> Unit
                is ApiResult.BizError -> _message.value = describe(result.code, result.message)
                is ApiResult.NetworkError -> _message.value = "网络异常，无法签发通话令牌"
            }
        }
    }

    fun logout() {
        viewModelScope.launch { auth.logout() }
    }

    /** 端侧自产的中文提示直接透出；服务端英文 message 一律按错误码映射。 */
    private fun describe(code: Int, message: String): String =
        if (message.any { it.code in 0x4E00..0x9FFF }) message else ErrorCodes.describe(code, message)
}
