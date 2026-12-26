package com.keimai.crm.feature.call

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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material3.Button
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.keimai.crm.ui.SimOption

/** CH-49：拨号键盘直拨。号码合法后走 /calls/token，复用原通话采集与上报链路。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManualDialScreen(
    simOptions: List<SimOption>,
    callState: CallUiState,
    onCall: (String) -> Unit,
) {
    var number by remember { mutableStateOf("") }
    val valid = number.length == 11 && Regex("^1[3-9]\\d{9}$").matches(number)

    // CH-54：一通电话结束后清空输入框，避免下次拨打还要逐位删除旧号码。
    LaunchedEffect(callState) {
        if (callState is CallUiState.Collected || callState is CallUiState.Failed) {
            number = ""
        }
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

        Spacer(modifier = Modifier.weight(1f))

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
