package com.keimai.crm.feature.call

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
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
import com.keimai.crm.core.net.CallSessionDto
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.clearIfUnauthorized
import com.keimai.crm.core.time.TimeUtil
import com.keimai.crm.data.repo.CallRepository
import com.keimai.crm.ui.common.Dict
import com.keimai.crm.ui.common.LoadingBox
import com.keimai.crm.ui.common.MessageBox
import com.keimai.crm.ui.common.StatusTag
import com.keimai.crm.ui.theme.DangerRed
import com.keimai.crm.ui.theme.NeutralGrey
import com.keimai.crm.ui.theme.OkGreen
import com.keimai.crm.ui.theme.WarnAmber
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class CallRecordsViewModel @Inject constructor(
    private val repo: CallRepository,
    private val store: TokenStore,
) : ViewModel() {

    data class UiState(
        val loading: Boolean = false,
        val items: List<CallSessionDto> = emptyList(),
        val error: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun load() {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val result = repo.list(limit = 100)) {
                is ApiResult.Success -> _state.update { it.copy(loading = false, items = result.data) }
                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(result.code)
                    _state.update {
                        it.copy(loading = false, error = ErrorCodes.describe(result.code, result.message))
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(loading = false, error = "网络异常，请稍后重试")
                }
            }
        }
    }
}

/**
 * 通话记录。服务端对 SALES 强制收窄为本人；不做轮询，靠 [refreshTrigger]（采集完成后 +1）与手动刷新。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CallRecordsScreen(
    refreshTrigger: Int,
    viewModel: CallRecordsViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsState()

    LaunchedEffect(refreshTrigger) { viewModel.load() }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text("通话记录") },
            actions = {
                IconButton(onClick = viewModel::load) {
                    Icon(imageVector = Icons.Default.Refresh, contentDescription = "刷新")
                }
            },
        )

        val error = state.error
        when {
            state.loading && state.items.isEmpty() -> LoadingBox()
            error != null && state.items.isEmpty() -> MessageBox(error, "重试", viewModel::load)
            state.items.isEmpty() -> MessageBox("暂无通话记录")
            else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                items(state.items, key = { it.id }) { row -> CallRow(row) }
            }
        }
    }
}

@Composable
private fun CallRow(row: CallSessionDto) {
    Card(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = TimeUtil.displayDateTime(row.callDateMs),
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    text = TimeUtil.formatDuration(row.durationSec),
                    style = MaterialTheme.typography.titleMedium,
                )
            }

            Row(modifier = Modifier.padding(top = 6.dp)) {
                StatusTag(Dict.direction(row.direction), Dict.statusColor(row.direction))
                Spacer(modifier = Modifier.width(6.dp))
                if (row.isValid == 1) {
                    StatusTag("有效", OkGreen)
                } else {
                    StatusTag("无效", DangerRed)
                }
                Spacer(modifier = Modifier.width(6.dp))
                if (row.isCountedPerformance == 1) {
                    StatusTag("计入绩效", OkGreen)
                } else {
                    StatusTag("不计绩效", NeutralGrey)
                }
            }

            Text(
                text = "归属月 ${row.belongMonth} · 客户 ${row.customerId ?: "未关联"}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
            Text(
                text = "来源 ${Dict.dataSource(row.dataSource)} · 置信度 ${Dict.confidence(row.confidence)}" +
                    " · ${Dict.reviewStatus(row.reviewStatus)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            row.reasonCode?.takeIf { it.isNotBlank() }?.let { reason ->
                Text(
                    text = "原因：$reason",
                    style = MaterialTheme.typography.bodySmall,
                    color = WarnAmber,
                )
            }
        }
    }
}
