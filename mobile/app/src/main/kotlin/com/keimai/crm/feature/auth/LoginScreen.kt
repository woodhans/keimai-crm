package com.keimai.crm.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.data.repo.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class LoginViewModel @Inject constructor(
    private val auth: AuthRepository,
    private val store: TokenStore,
) : ViewModel() {

    data class UiState(
        val account: String = "",
        val password: String = "",
        val baseUrl: String = "",
        val remember: Boolean = true,
        val showServer: Boolean = false,
        val loading: Boolean = false,
        val error: String? = null,
    )

    private val _state = MutableStateFlow(
        UiState(
            account = store.rememberedAccount.orEmpty(),
            password = store.rememberedPassword.orEmpty(),
            baseUrl = store.baseUrl,
            remember = store.rememberCredentials,
        ),
    )
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun onAccount(value: String) = _state.update { it.copy(account = value, error = null) }

    fun onPassword(value: String) = _state.update { it.copy(password = value, error = null) }

    fun onBaseUrl(value: String) = _state.update { it.copy(baseUrl = value) }

    fun onRemember(value: Boolean) = _state.update { it.copy(remember = value) }

    fun toggleServer() = _state.update { it.copy(showServer = !it.showServer) }

    fun submit() {
        val current = _state.value
        when {
            current.account.isBlank() || current.password.isBlank() -> {
                _state.update { it.copy(error = "请输入账号和密码") }
                return
            }

            current.baseUrl.isBlank() -> {
                _state.update { it.copy(error = "请填写服务器地址") }
                return
            }
        }

        // 地址先落盘：BaseUrlInterceptor 每次请求都读 store，登录请求本身就用新地址。
        store.baseUrl = current.baseUrl
        _state.update { it.copy(loading = true, error = null) }

        viewModelScope.launch {
            when (val result = auth.login(current.account, current.password)) {
                is ApiResult.Success -> {
                    // CH-56：勾选记住则加密保存账号密码，下次登录无需重新输入；取消勾选则清除。
                    if (current.remember) {
                        store.saveRememberedCredentials(current.account.trim(), current.password)
                    } else {
                        store.rememberCredentials = false
                        store.clearRememberedCredentials()
                    }
                    _state.update { it.copy(loading = false) }
                }
                is ApiResult.BizError -> {
                    // CH-69：登录 40101 表示账号/口令不匹配，清除可能过期的记住密码并给出准确提示。
                    if (result.code == ErrorCodes.UNAUTHORIZED) {
                        store.clearRememberedCredentials()
                    }
                    _state.update {
                        it.copy(
                            loading = false,
                            password = if (result.code == ErrorCodes.UNAUTHORIZED) "" else it.password,
                            error = if (result.code == ErrorCodes.UNAUTHORIZED) {
                                "账号或密码错误，请重新输入密码（已清除记住的旧密码）"
                            } else {
                                ErrorCodes.describe(result.code, result.message)
                            },
                        )
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(loading = false, error = "无法连接服务器，请检查服务器地址与网络")
                }
            }
        }
    }
}

@Composable
fun LoginScreen(viewModel: LoginViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsState()

    var showPassword by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text("KeiMai CRM", style = MaterialTheme.typography.headlineMedium)
        Text(
            text = "销售人员端",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp, bottom = 24.dp),
        )

        OutlinedTextField(
            value = state.account,
            onValueChange = viewModel::onAccount,
            label = { Text("账号") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        OutlinedTextField(
            value = state.password,
            onValueChange = viewModel::onPassword,
            label = { Text("密码") },
            singleLine = true,
            visualTransformation = if (showPassword) {
                VisualTransformation.None
            } else {
                PasswordVisualTransformation()
            },
            trailingIcon = {
                IconButton(onClick = { showPassword = !showPassword }) {
                    Icon(
                        imageVector = if (showPassword) Icons.Filled.Visibility else Icons.Filled.VisibilityOff,
                        contentDescription = if (showPassword) "隐藏密码" else "显示密码",
                    )
                }
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
        )

        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(checked = state.remember, onCheckedChange = viewModel::onRemember)
            Text("记住账号密码（下次免输入）")
        }

        TextButton(
            onClick = viewModel::toggleServer,
            modifier = Modifier.padding(top = 4.dp),
        ) {
            Text(if (state.showServer) "收起服务器地址" else "修改服务器地址")
        }

        if (state.showServer) {
            OutlinedTextField(
                value = state.baseUrl,
                onValueChange = viewModel::onBaseUrl,
                label = { Text("服务器地址") },
                placeholder = { Text("http://192.168.1.10:8443") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        state.error?.let { error ->
            Text(
                text = error,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 8.dp),
            )
        }

        Button(
            onClick = viewModel::submit,
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth().padding(top = 20.dp),
        ) {
            Text(if (state.loading) "登录中…" else "登录")
        }
    }
}
