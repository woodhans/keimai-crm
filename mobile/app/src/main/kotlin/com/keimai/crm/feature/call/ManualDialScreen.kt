package com.keimai.crm.feature.call

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.CallPhoneHistoryDto
import com.keimai.crm.core.time.TimeUtil
import com.keimai.crm.data.repo.CallRepository
import com.keimai.crm.ui.SimOption
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/** CH-74：拨号键盘历史通话查询 ViewModel。 */
@HiltViewModel
class ManualDialViewModel @Inject constructor(
    private val repo: CallRepository,
) : ViewModel() {
    private val _history = MutableStateFlow<List<CallPhoneHistoryDto>>(emptyList())
    val history: StateFlow<List<CallPhoneHistoryDto>> = _history.asStateFlow()

    fun load(phone: String) {
        viewModelScope.launch {
            _history.value = when (val result = repo.historyByPhone(phone)) {
                is ApiResult.Success -> result.data
                else -> emptyList()
            }
        }
    }

    fun clear() {
        _history.value = emptyList()
    }
}

/** CH-49：拨号键盘直拨。号码合法后走 /calls/token，复用原通话采集与上报链路。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManualDialScreen(
    simOptions: List<SimOption>,
    callState: CallUiState,
    onCall: (String) -> Unit,
    viewModel: ManualDialViewModel = hiltViewModel(),
) {
    var number by remember { mutableStateOf("") }
    val valid = number.length == 11 && Regex("^1[3-9]\\d{9}$").matches(number)
    val history by viewModel.history.collectAsState()

    // CH-54：一通电话结束后清空输入框，避免下次拨打还要逐位删除旧号码。
    LaunchedEffect(callState) {
        if (callState is CallUiState.Collected || callState is CallUiState.Failed) {
            number = ""
        }
    }

    // CH-74：输入满 11 位合法手机号后查询并展示该客户历史沟通记录。
    LaunchedEffect(number) {
        if (valid) viewModel.load(number) else viewModel.clear()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(title = { Text("拨号键盘") })

        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(modifier = Modifier.height(24.dp))
            Text(
                text = number.ifEmpty { "请输入 11 位手机号" },
                fontSize = 30.sp,
                textAlign = TextAlign.Center,
                color = if (number.isEmpty()) {
                    MaterialTheme.colorScheme.onSurfaceVariant
                } else {
                    MaterialTheme.colorScheme.onSurface
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(modifier = Modifier.height(8.dp))
            if (simOptions.isNotEmpty()) {
                Text(
                    text = "已绑定 ${simOptions.size} 张卡：${simOptions.joinToString(" / ") { it.label }}，拨打时可选择",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                text = "手动输入号码同样记录通话时长，命中已有客户时自动关联客户。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }

        // CH-74：输入满 11 位后，在此展示该客户的全部历史通话记录。
        Column(
            modifier = Modifier.fillMaxWidth().weight(1f).padding(horizontal = 16.dp),
        ) {
            if (valid) {
                Text(
                    text = "该客户历史沟通记录（${history.size} 条）",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 6.dp),
                )
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    items(history, key = { it.id }) { item ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = buildString {
                                    append(item.salesName)
                                    append(' ')
                                    append(TimeUtil.fullDateTime(item.callDateMs))
                                    append(" 拨打客户 ")
                                    append(item.customerName)
                                    append(' ')
                                    append(item.phonePlain)
                                    append(" 备注为：")
                                    append(item.note ?: "无")
                                },
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(10.dp),
                            )
                        }
                    }
                }
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val rows = listOf(
                listOf("1", "2", "3"),
                listOf("4", "5", "6"),
                listOf("7", "8", "9"),
                listOf("清空", "0", "退格"),
            )
            rows.forEach { row ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    row.forEach { key ->
                        Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.Center) {
                            when (key) {
                                "清空" -> IconButton(
                                    onClick = { number = "" },
                                    enabled = number.isNotEmpty(),
                                    modifier = Modifier.size(64.dp),
                                ) { Text("清空") }

                                "退格" -> IconButton(
                                    onClick = { number = number.dropLast(1) },
                                    enabled = number.isNotEmpty(),
                                    modifier = Modifier.size(64.dp),
                                ) {
                                    Text("⌫", style = MaterialTheme.typography.titleLarge)
                                }

                                else -> OutlinedButton(
                                    onClick = { if (number.length < 11) number += key },
                                    shape = CircleShape,
                                    modifier = Modifier.size(64.dp),
                                ) {
                                    Text(key, style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))
            Button(
                onClick = { onCall(number) },
                enabled = valid,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) {
                Icon(Icons.Default.Call, contentDescription = null)
                Spacer(modifier = Modifier.width(8.dp))
                Text("拨打", style = MaterialTheme.typography.titleMedium)
            }
            Spacer(modifier = Modifier.height(24.dp))
        }
    }
}
