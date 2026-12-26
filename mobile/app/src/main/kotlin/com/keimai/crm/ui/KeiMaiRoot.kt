package com.keimai.crm.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import com.keimai.crm.feature.auth.LoginScreen
import com.keimai.crm.feature.call.CallPermissions
import com.keimai.crm.feature.call.CallRecordsScreen
import com.keimai.crm.feature.call.CallUiState
import com.keimai.crm.feature.call.ManualDialScreen
import com.keimai.crm.feature.customers.CustomerDetailScreen
import com.keimai.crm.feature.customers.CustomersScreen
import com.keimai.crm.feature.followup.FollowUpPrompt
import com.keimai.crm.feature.followup.FollowUpPromptBus
import com.keimai.crm.feature.followup.FollowUpRegistrationScreen
import com.keimai.crm.feature.me.MeScreen
import com.keimai.crm.ui.theme.DangerRed
import com.keimai.crm.ui.theme.OkGreen

/**
 * 根容器：未登录显示登录页，已登录进入四页签（客户 / 拨号 / 通话 / 我的）。
 *
 * 通话状态条常驻顶部（拨号中 / 通话中 / 已记录 / 失败），与当前页签无关。
 */
@Composable
fun KeiMaiRoot(app: AppViewModel = hiltViewModel()) {
    val session by app.session.collectAsState()
    val callState by app.callState.collectAsState()
    val pending by app.pendingCount.collectAsState()
    val message by app.message.collectAsState()
    val simChoice by app.pendingSimChoice.collectAsState()
    var followUpPrompt by remember { mutableStateOf<FollowUpPrompt?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current

    LaunchedEffect(session) {
        if (session != null) app.refreshSimOptions()
    }

    LaunchedEffect(Unit) {
        app.followUpPrompts.collect { prompt ->
            if (session !== null) followUpPrompt = prompt
        }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { /* 拒绝的权限由端侧降级处理：见 CallPermissions / CallCoordinator */ }

    LaunchedEffect(Unit) {
        val missing = CallPermissions.missing(context).toMutableList()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, CallPermissions.NOTIFICATION) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            missing += CallPermissions.NOTIFICATION
        }
        if (missing.isNotEmpty()) permissionLauncher.launch(missing.toTypedArray())
    }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        app.clearMessage()
    }

    Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            CallStateBanner(state = callState, onDismiss = app::dismissCallState)
            Box(modifier = Modifier.weight(1f)) {
                if (session == null) {
                    LoginScreen()
                } else {
                    MainTabs(app = app, pending = pending)
                }
            }
        }
    }

    simChoice?.let { choice ->
        SimPickerDialog(
            options = choice.options,
            onConfirm = app::confirmSimChoice,
            onDismiss = app::cancelSimChoice,
        )
    }

    followUpPrompt?.let { prompt ->
        AlertDialog(
            onDismissRequest = { followUpPrompt = null },
            title = null,
            text = {
                FollowUpRegistrationScreen(
                    prompt = prompt,
                    onClose = { followUpPrompt = null },
                )
            },
            confirmButton = {},
            dismissButton = {},
        )
    }
}

/** CH-50：绑定 2 张及以上手机卡时，呼叫前选择主卡/副卡。 */
@Composable
private fun SimPickerDialog(
    options: List<SimOption>,
    onConfirm: (SimOption) -> Unit,
    onDismiss: () -> Unit,
) {
    var selected by remember(options) { mutableStateOf(options.firstOrNull()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("选择呼叫手机卡") },
        text = {
            Column {
                Text(
                    text = "该账号已绑定主卡/副卡，请选择本次呼叫使用的号码：",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                options.forEach { option ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(
                            selected = selected == option,
                            onClick = { selected = option },
                        )
                        Text(
                            text = "${option.label}  ${option.phone}",
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.padding(start = 8.dp),
                        )
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = { selected?.let(onConfirm) },
                enabled = selected != null,
            ) { Text("呼叫") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("取消") }
        },
    )
}

private enum class MainTab(val label: String) {
    CUSTOMERS("客户"),
    DIAL("拨号"),
    CALLS("通话"),
    ME("我的"),
}

@Composable
private fun MainTabs(app: AppViewModel, pending: Int) {
    var tabName by rememberSaveable { mutableStateOf(MainTab.CUSTOMERS.name) }
    var selectedCustomerId by rememberSaveable { mutableStateOf<Long?>(null) }
    var callsRefresh by remember { mutableIntStateOf(0) }
    val callState by app.callState.collectAsState()
    val simOptions by app.simOptions.collectAsState()
    val tab = MainTab.valueOf(tabName)

    // 一通电话采集完成后，让通话记录页重新拉一次（遵守零轮询）。
    LaunchedEffect(callState) {
        if (callState is CallUiState.Collected) callsRefresh++
    }

    val showBottomBar = tab != MainTab.CUSTOMERS || selectedCustomerId == null

    Scaffold(
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    MainTab.entries.forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = {
                                tabName = item.name
                                selectedCustomerId = null
                            },
                            icon = { Icon(imageVector = iconOf(item), contentDescription = item.label) },
                            label = { Text(item.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when (tab) {
                MainTab.CUSTOMERS -> {
                    val customerId = selectedCustomerId
                    if (customerId == null) {
                        CustomersScreen(onOpen = { selectedCustomerId = it })
                    } else {
                        CustomerDetailScreen(
                            customerId = customerId,
                            onBack = { selectedCustomerId = null },
                            onDial = { id, name, phone, index ->
                                app.requestDial(
                                    DialIntent.Customer(
                                        customerId = id,
                                        customerName = name,
                                        phone = phone,
                                        phoneIndex = index,
                                    ),
                                )
                            },
                        )
                    }
                }

                MainTab.DIAL -> ManualDialScreen(
                    simOptions = simOptions,
                    callState = callState,
                    onCall = { app.requestDial(DialIntent.Manual(it)) },
                )

                MainTab.CALLS -> CallRecordsScreen(
                    refreshTrigger = callsRefresh,
                    onRedial = { row ->
                        app.requestDial(
                            DialIntent.Redial(
                                callSessionId = row.id,
                                customerId = row.customerId,
                                customerName = "客户 ${row.customerId ?: "—"}",
                            ),
                        )
                    },
                )

                MainTab.ME -> MeScreen(pending = pending)
            }
        }
    }
}

private fun iconOf(tab: MainTab): ImageVector = when (tab) {
    MainTab.CUSTOMERS -> Icons.Default.List
    MainTab.DIAL -> Icons.Default.Call
    MainTab.CALLS -> Icons.Default.Call
    MainTab.ME -> Icons.Default.Person
}

@Composable
private fun CallStateBanner(state: CallUiState, onDismiss: () -> Unit) {
    val text: String
    val color: Color
    when (state) {
        is CallUiState.Dialing -> {
            text = "正在呼叫 ${state.customerName}…"
            color = MaterialTheme.colorScheme.primary
        }

        is CallUiState.InCall -> {
            text = "通话中：${state.customerName}，结束后自动记录时长"
            color = OkGreen
        }

        is CallUiState.Collected -> {
            text = state.message
            color = OkGreen
        }

        is CallUiState.Failed -> {
            text = state.message
            color = DangerRed
        }

        CallUiState.Idle -> return
    }

    Surface(
        color = color.copy(alpha = 0.12f),
        contentColor = color,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = text,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
            if (state is CallUiState.Collected || state is CallUiState.Failed) {
                TextButton(onClick = onDismiss) { Text("知道了") }
            }
        }
    }
}
