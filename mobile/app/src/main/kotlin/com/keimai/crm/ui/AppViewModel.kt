package com.keimai.crm.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.Session
import com.keimai.crm.core.net.SessionRefresher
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** CH-50：销售手机主卡/副卡选项，label 为「主卡」「副卡1」「副卡2」。 */
data class SimOption(val label: String, val phone: String)

/** 统一拨号意图：所有入口（客户详情、拨号键盘、通话记录续拨）都经此发起，以便统一选卡。 */
sealed interface DialIntent {
    data class Customer(
        val customerId: Long,
        val customerName: String,
        val phone: String? = null,
        val phoneIndex: Int? = null,
    ) : DialIntent

    /** CH-49：拨号键盘手动输入号码。 */
    data class Manual(val phone: String) : DialIntent

    data class Redial(
        val callSessionId: Long,
        val customerId: Long?,
        val customerName: String,
    ) : DialIntent
}

data class PendingSimChoice(
    val intent: DialIntent,
    val options: List<SimOption>,
)

/**
 * App 级状态：会话守卫、通话状态条、待补传条数、全局错误提示、主副卡选卡。
 *
 * 拨号入口收敛在这里，页面只负责把拨号意图交出来。
 */
@HiltViewModel
class AppViewModel @Inject constructor(
    private val store: TokenStore,
    private val auth: AuthRepository,
    private val coordinator: CallCoordinator,
    private val refresher: SessionRefresher,
    followUpBus: FollowUpPromptBus,
) : ViewModel() {

    /** 有效通话上报成功后由 Worker 发出，UI 弹「有效沟通登记」。 */
    val followUpPrompts: SharedFlow<com.keimai.crm.feature.followup.FollowUpPrompt> =
        followUpBus.prompts

    val session: StateFlow<Session?> = store.session

    val callState: StateFlow<CallUiState> = coordinator.state

    val pendingCount: StateFlow<Int> = coordinator.pendingCount
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    private val _simOptions = MutableStateFlow<List<SimOption>>(emptyList())
    val simOptions: StateFlow<List<SimOption>> = _simOptions.asStateFlow()

    private val _pendingSimChoice = MutableStateFlow<PendingSimChoice?>(null)
    val pendingSimChoice: StateFlow<PendingSimChoice?> = _pendingSimChoice.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    init {
        // 冷启动回补：上次进程被杀时留下的在途会话，重新读一次系统通话记录补上报；
        // 同时立即补传 Room 队列（CH-55：不依赖 WorkManager 调度）。
        if (store.isLoggedIn) {
            viewModelScope.launch(Dispatchers.IO) {
                refresher.ensureFresh()
                coordinator.recoverOpenSessions()
                coordinator.flushPending()
            }
            refreshSimOptions()
            startTokenKeepAlive()
        }
    }

    /** CH-56：进程存活期间每 30 分钟主动检查并旋转令牌，避免 access/refresh 过期误踢下线。 */
    private fun startTokenKeepAlive() {
        viewModelScope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(30 * 60 * 1000L)
                if (!store.isLoggedIn) break
                refresher.ensureFresh()
            }
        }
    }

    fun onAppResumed() {
        if (store.isLoggedIn) {
            viewModelScope.launch(Dispatchers.IO) { refresher.ensureFresh() }
        }
        coordinator.onAppResumed()
    }

    fun dismissCallState() = coordinator.dismiss()

    fun clearMessage() {
        _message.value = null
    }

    /** CH-50：登录后/进入拨号前刷新主卡/副卡绑定列表。 */
    fun refreshSimOptions() {
        viewModelScope.launch {
            when (val result = auth.profile()) {
                is ApiResult.Success -> _simOptions.value = parseSimOptions(result.data.simPhones)
                is ApiResult.BizError -> Unit
                is ApiResult.NetworkError -> Unit
            }
        }
    }

    /** 入口统一调用：绑定 ≥2 张卡时弹选卡框，否则直接拨号。 */
    fun requestDial(intent: DialIntent) {
        val options = _simOptions.value
        if (options.size >= 2) {
            _pendingSimChoice.value = PendingSimChoice(intent, options)
        } else {
            executeDial(intent, options.firstOrNull()?.phone)
        }
    }

    fun confirmSimChoice(option: SimOption) {
        val pending = _pendingSimChoice.value ?: return
        _pendingSimChoice.value = null
        executeDial(pending.intent, option.phone)
    }

    fun cancelSimChoice() {
        _pendingSimChoice.value = null
    }

    private fun executeDial(intent: DialIntent, sourceSim: String?) {
        viewModelScope.launch {
            val result = when (intent) {
                is DialIntent.Customer -> coordinator.dial(
                    customerId = intent.customerId,
                    customerName = intent.customerName,
                    phone = intent.phone,
                    phoneIndex = intent.phoneIndex,
                    sourceSim = sourceSim,
                )

                is DialIntent.Manual -> coordinator.dialManual(
                    phone = intent.phone,
                    sourceSim = sourceSim,
                )

                is DialIntent.Redial -> coordinator.redial(
                    callSessionId = intent.callSessionId,
                    customerId = intent.customerId,
                    customerName = intent.customerName,
                    sourceSim = sourceSim,
                )
            }
            when (result) {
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

    companion object {
        /** 「主卡;副卡1;副卡2」→ 带标签的列表；空串返回空列表。 */
        internal fun parseSimOptions(raw: String?): List<SimOption> {
            val phones = raw?.split(';')?.map { it.trim() }?.filter { it.isNotEmpty() }.orEmpty()
            return phones.mapIndexed { index, phone ->
                SimOption(if (index == 0) "主卡" else "副卡$index", phone)
            }
        }
    }
}
