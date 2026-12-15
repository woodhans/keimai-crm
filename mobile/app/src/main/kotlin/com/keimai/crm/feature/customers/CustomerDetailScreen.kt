package com.keimai.crm.feature.customers

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.CustomerDetailDto
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.TrajectoryDto
import com.keimai.crm.core.net.clearIfUnauthorized
import com.keimai.crm.core.time.TimeUtil
import com.keimai.crm.data.repo.CustomerRepository
import com.keimai.crm.ui.common.Dict
import com.keimai.crm.ui.common.InfoRow
import com.keimai.crm.ui.common.LoadingBox
import com.keimai.crm.ui.common.MessageBox
import com.keimai.crm.ui.common.StatusTag
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * 轨迹 key 必须绝对唯一。
 *
 * 服务端每次 GET /customers/{id} 都会写一条 CUSTOMER_READ_PLAIN_PHONE 审计，
 * 多条日志的 at/action/actorId 可能完全相同（同一秒、同一操作人），
 * 只用业务字段拼 key 会触发 Compose IllegalArgumentException 崩溃。
 */
internal fun trajectoryKey(index: Int, row: TrajectoryDto): String =
    "$index|${row.at}|${row.action}|${row.actorId ?: "null"}"

/** 「;」分隔串 → 逐号列表；兼容服务端旧版只下发字符串的情况。 */
internal fun splitPhoneValues(raw: String?): List<String> =
    raw?.split(';')
        ?.map { it.trim() }
        ?.filter { it.isNotEmpty() }
        .orEmpty()

/** V2.2 展示口径：手机号1 / 手机号2 / 手机号3、更多电话1 / 更多电话2 / 更多电话3。 */
internal fun labeledPhoneValues(prefix: String, values: List<String>): List<Pair<String, String>> {
    val cleaned = values.map { it.trim() }.filter { it.isNotEmpty() }
    return if (cleaned.isEmpty()) {
        listOf("${prefix}1" to "—")
    } else {
        cleaned.mapIndexed { index, value -> "${prefix}${index + 1}" to value }
    }
}

/** V2.3：呼叫按钮数据源。手机号用 1-based 下标选号（销售只见脱敏串），更多电话用原值。 */
internal data class DialOption(
    val label: String,
    val display: String,
    val phone: String? = null,
    val phoneIndex: Int? = null,
)

internal fun dialButtonLabel(phone: String): String {
    val normalized = phone.replace(Regex("[\\s()-]"), "")
    return if (normalized.length >= 7) {
        "${normalized.take(3)}****${normalized.takeLast(4)}"
    } else {
        normalized
    }
}

internal fun dialOptions(detail: CustomerDetailDto): List<DialOption> {
    val mobile = detail.phonePlainList
        .ifEmpty { detail.phones }
        .ifEmpty { splitPhoneValues(detail.phoneMask) }
    val mobileOptions = labeledPhoneValues("手机号", mobile)
        .filter { it.second != "—" }
        .mapIndexed { index, entry ->
            DialOption(
                label = entry.first,
                display = dialButtonLabel(entry.second),
                phoneIndex = index + 1,
            )
        }
    val more = detail.morePhoneList.ifEmpty { splitPhoneValues(detail.morePhones) }
    val moreOptions = labeledPhoneValues("更多电话", more)
        .filter { it.second != "—" }
        .map { entry ->
            DialOption(
                label = entry.first,
                display = dialButtonLabel(entry.second),
                phone = entry.second,
            )
        }
    return mobileOptions + moreOptions
}

@HiltViewModel
class CustomerDetailViewModel @Inject constructor(
    private val repo: CustomerRepository,
    private val store: TokenStore,
) : ViewModel() {

    data class UiState(
        val loading: Boolean = false,
        val detail: CustomerDetailDto? = null,
        val trajectory: List<TrajectoryDto> = emptyList(),
        val error: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun load(customerId: Long) {
        _state.update { UiState(loading = true) }
        viewModelScope.launch {
            when (val detail = repo.detail(customerId)) {
                is ApiResult.Success -> {
                    // 轨迹失败不影响主信息展示。
                    val trajectory = (repo.trajectory(customerId) as? ApiResult.Success)?.data.orEmpty()
                    _state.update { it.copy(loading = false, detail = detail.data, trajectory = trajectory) }
                }

                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(detail.code)
                    _state.update {
                        it.copy(loading = false, error = ErrorCodes.describe(detail.code, detail.message))
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(loading = false, error = "网络异常，请稍后重试")
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomerDetailScreen(
    customerId: Long,
    onBack: () -> Unit,
    onDial: (Long, String, String?, Int?) -> Unit,
    viewModel: CustomerDetailViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsState()

    LaunchedEffect(customerId) { viewModel.load(customerId) }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("客户详情") },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(imageVector = Icons.Default.ArrowBack, contentDescription = "返回")
                }
            },
            actions = {
                IconButton(onClick = { viewModel.load(customerId) }) {
                    Icon(imageVector = Icons.Default.Refresh, contentDescription = "刷新")
                }
            },
        )

        val detail = state.detail
        val error = state.error
        when {
            state.loading && detail == null -> LoadingBox()
            error != null && detail == null -> MessageBox(
                message = error,
                actionLabel = "重试",
                onAction = { viewModel.load(customerId) },
            )
            detail == null -> MessageBox("未找到客户")
            else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                item {
                    Card(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(text = detail.name, style = MaterialTheme.typography.titleLarge)
                            Row(modifier = Modifier.padding(top = 6.dp)) {
                                StatusTag(
                                    Dict.customerStatus(detail.status),
                                    Dict.statusColor(detail.status),
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                StatusTag(
                                    Dict.poolStatus(detail.poolStatus),
                                    Dict.statusColor(detail.poolStatus),
                                )
                            }

                            val options = dialOptions(detail)
                            if (options.isEmpty()) {
                                Button(
                                    onClick = {},
                                    enabled = false,
                                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                                ) {
                                    Text("暂无可拨打号码")
                                }
                            } else if (options.size == 1) {
                                val only = options[0]
                                Button(
                                    onClick = {
                                        onDial(detail.id, detail.name, only.phone, only.phoneIndex)
                                    },
                                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Call,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("呼叫客户")
                                }
                            } else {
                                options.forEach { option ->
                                    Button(
                                        onClick = {
                                            onDial(
                                                detail.id,
                                                detail.name,
                                                option.phone,
                                                option.phoneIndex,
                                            )
                                        },
                                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Call,
                                            contentDescription = null,
                                            modifier = Modifier.size(18.dp),
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text("呼叫客户${option.display}")
                                    }
                                }
                            }

                            Text(
                                text = "号码由系统一次性下发，通话结束后自动记录时长；可在通话记录中写备注",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }

                item {
                    Card(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "客户资料",
                                style = MaterialTheme.typography.titleMedium,
                                modifier = Modifier.padding(bottom = 6.dp),
                            )
                            InfoRow("法定代表人", detail.name)
                            val phoneValues = detail.phonePlainList
                                .ifEmpty { detail.phones }
                                .ifEmpty { splitPhoneValues(detail.phoneMask) }
                            labeledPhoneValues("手机号", phoneValues).forEach { (label, value) ->
                                InfoRow(label, value)
                            }
                            InfoRow("公司", detail.company)
                            InfoRow("职位", detail.title)
                            InfoRow("微信", detail.wechatId)
                            InfoRow("来源", detail.source)
                            InfoRow("成立日期", detail.establishDate)
                            InfoRow("公司地址", detail.registeredAddress)
                            InfoRow("所属行业", detail.industry)
                            val moreValues = detail.morePhoneList
                                .ifEmpty { splitPhoneValues(detail.morePhones) }
                            labeledPhoneValues("更多电话", moreValues).forEach { (label, value) ->
                                InfoRow(label, value)
                            }
                            InfoRow("业务员", detail.ownerName ?: "未分配")
                            InfoRow("备注", detail.remark)
                        }
                    }
                }

                item {
                    Text(
                        text = "轨迹（${state.trajectory.size}）",
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 6.dp),
                    )
                }

                itemsIndexed(
                    items = state.trajectory,
                    key = { index, row -> trajectoryKey(index, row) },
                ) { _, row ->
                    Box(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = Dict.trajectoryAction(row.action),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(
                                text = "${displayAt(row.at)} · 操作人 ${row.actorId ?: "系统"}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    HorizontalDivider()
                }
            }
        }
    }
}

private fun displayAt(iso: String): String {
    val epochMs = TimeUtil.parseIsoToEpochMs(iso) ?: return iso
    return TimeUtil.displayDateTime(epochMs)
}
