package com.keimai.crm.feature.me

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.config.AppConfig
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.EffectiveThresholdDto
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.PerformanceResultDto
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.clearIfUnauthorized
import com.keimai.crm.data.queue.ReportUploader
import com.keimai.crm.data.repo.AuthRepository
import com.keimai.crm.data.repo.PerformanceRepository
import com.keimai.crm.ui.common.Dict
import com.keimai.crm.ui.common.InfoRow
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class MeViewModel @Inject constructor(
    private val performance: PerformanceRepository,
    private val store: TokenStore,
    private val auth: AuthRepository,
    private val uploader: ReportUploader,
) : ViewModel() {

    data class UiState(
        val loading: Boolean = false,
        val performance: PerformanceResultDto? = null,
        val threshold: EffectiveThresholdDto? = null,
        val error: String? = null,
        val baseUrl: String = "",
        val notice: String? = null,
    )

    private val _state = MutableStateFlow(UiState(baseUrl = store.baseUrl))
    val state: StateFlow<UiState> = _state.asStateFlow()

    val account: String get() = store.account
    val role: String get() = store.role
    val deviceId: String get() = store.deviceId

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            val perfResult = performance.my()
            val thresholdResult = performance.effectiveThreshold()
            when (perfResult) {
                is ApiResult.Success -> _state.update {
                    it.copy(
                        loading = false,
                        performance = perfResult.data,
                        threshold = (thresholdResult as? ApiResult.Success)?.data,
                    )
                }

                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(perfResult.code)
                    _state.update {
                        it.copy(loading = false, error = ErrorCodes.describe(perfResult.code, perfResult.message))
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(loading = false, error = "网络异常，请稍后重试")
                }
            }
        }
    }

    fun onBaseUrl(value: String) = _state.update { it.copy(baseUrl = value) }

    fun saveBaseUrl() {
        store.baseUrl = _state.value.baseUrl
        _state.update { it.copy(baseUrl = store.baseUrl, notice = "服务器地址已保存") }
    }

    fun clearNotice() = _state.update { it.copy(notice = null) }

    /** CH-55：手动补传积压的通话上报，避免后台调度被 ROM 限制后无入口可恢复。 */
    fun flushPending() {
        _state.update { it.copy(notice = "正在补传通话记录…") }
        viewModelScope.launch {
            val allSent = uploader.flush()
            _state.update {
                it.copy(
                    notice = if (allSent) "通话记录已全部补传" else "部分记录暂未送达，联网后会自动重试",
                )
            }
        }
    }

    fun logout() {
        viewModelScope.launch { auth.logout() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MeScreen(
    pending: Int,
    viewModel: MeViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsState()

    // 保存地址的提示 2 秒后自动消失；页面没有独立 Snackbar 宿主。
    LaunchedEffect(state.notice) {
        if (state.notice == null) return@LaunchedEffect
        delay(2_000)
        viewModel.clearNotice()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(title = { Text("我的") })

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(12.dp),
        ) {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("账号", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 6.dp))
                    InfoRow("账号", viewModel.account)
                    InfoRow("角色", Dict.role(viewModel.role))
                    InfoRow("设备号", viewModel.deviceId)
                    InfoRow("APP 版本", AppConfig.appVersion)
                    InfoRow("待补传上报", if (pending > 0) "$pending 条（联网后自动补传）" else "无")
                    OutlinedButton(
                        onClick = viewModel::flushPending,
                        modifier = Modifier.padding(top = 8.dp),
                    ) {
                        Text("立即补传通话记录")
                    }
                }
            }

            Card(modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("本月绩效", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 6.dp))
                    val perf = state.performance
                    if (perf == null) {
                        Text(
                            text = state.error ?: "本月暂无结算数据",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        InfoRow("月份", perf.month)
                        InfoRow("有效通话", "${perf.validCalls} / ${perf.monthlyTarget}")
                        InfoRow("完成率", perf.completionRate)
                        InfoRow("应发金额", "${perf.payableAmount} 元")
                        InfoRow("工资", "${perf.salaryAmount} 元")
                        InfoRow("结算状态", Dict.settleStatus(perf.status))
                    }
                    state.threshold?.let { threshold ->
                        InfoRow("当前阈值", "${threshold.sec} 秒（${threshold.level}）")
                    }
                    OutlinedButton(
                        onClick = viewModel::load,
                        enabled = !state.loading,
                        modifier = Modifier.padding(top = 8.dp),
                    ) {
                        Text(if (state.loading) "刷新中…" else "刷新")
                    }
                }
            }

            Card(modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Text("服务器地址", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(bottom = 6.dp))
                    OutlinedTextField(
                        value = state.baseUrl,
                        onValueChange = viewModel::onBaseUrl,
                        singleLine = true,
                        placeholder = { Text("http://192.168.1.10:8443") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        text = "只填到端口即可，不要带 /api/v1。",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    OutlinedButton(
                        onClick = viewModel::saveBaseUrl,
                        modifier = Modifier.padding(top = 8.dp),
                    ) {
                        Text("保存")
                    }
                    state.notice?.let {
                        Text(
                            text = it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
            }

            Button(
                onClick = viewModel::logout,
                modifier = Modifier.fillMaxWidth().padding(top = 20.dp),
            ) {
                Text("退出登录")
            }

            Text(
                text = "已登录账号可查看完整手机号；拨号明文号码仅内存使用，不落盘，通话上报只传盲索引与脱敏串。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 12.dp, bottom = 24.dp),
            )
        }
    }
}
