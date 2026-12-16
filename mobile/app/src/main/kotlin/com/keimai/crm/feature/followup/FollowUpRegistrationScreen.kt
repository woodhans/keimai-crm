package com.keimai.crm.feature.followup

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.FollowUpCreateRequest
import com.keimai.crm.core.net.FollowUpTagInput
import com.keimai.crm.core.net.TagDictionaryItem
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.clearIfUnauthorized
import com.keimai.crm.data.repo.FollowUpRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

private const val SUMMARY_MIN = 10
private const val TAG_MIN = 1
private const val TAG_MAX = 5

internal val INTENTION_OPTIONS: List<Pair<String, String>> = listOf(
    "HIGH" to "高意向",
    "MID" to "中意向",
    "LOW" to "低意向",
    "NONE" to "无意向",
)

/** 校验：小结≥10字、意向合法、标签1~5、带值标签的 value 必填。 */
internal fun validateRegistration(
    summary: String,
    intention: String,
    selected: Set<Long>,
    values: Map<Long, String>,
    dictionary: List<TagDictionaryItem>,
): String? {
    if (summary.trim().length < SUMMARY_MIN) return "沟通小结至少 $SUMMARY_MIN 个字"
    if (INTENTION_OPTIONS.none { it.first == intention }) return "请选择意向"
    if (selected.size < TAG_MIN || selected.size > TAG_MAX) return "请选择 $TAG_MIN~$TAG_MAX 个业务标签"
    val byId = dictionary.associateBy { it.id }
    for (id in selected) {
        val item = byId[id]
        if (item != null && item.valueRequired == 1 && values[id].isNullOrBlank()) {
            return "标签「${item.tagName}」必须填写内容"
        }
    }
    return null
}

@HiltViewModel
class FollowUpRegistrationViewModel @Inject constructor(
    private val repo: FollowUpRepository,
    private val store: TokenStore,
) : ViewModel() {

    data class UiState(
        val loading: Boolean = true,
        val dictionary: List<TagDictionaryItem> = emptyList(),
        val summary: String = "",
        val intention: String = "NONE",
        val selected: Set<Long> = emptySet(),
        val values: Map<Long, String> = emptyMap(),
        val error: String? = null,
        val saved: Boolean = false,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    fun load() {
        viewModelScope.launch {
            when (val result = repo.dictionary()) {
                is ApiResult.Success -> _state.update {
                    it.copy(
                        loading = false,
                        dictionary = result.data.filter { item -> item.enabled == 1 },
                    )
                }

                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(result.code)
                    _state.update {
                        it.copy(loading = false, error = ErrorCodes.describe(result.code, result.message))
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(loading = false, error = "网络异常，标签字典加载失败")
                }
            }
        }
    }

    fun setSummary(value: String) = _state.update { it.copy(summary = value, error = null) }
    fun setIntention(value: String) = _state.update { it.copy(intention = value, error = null) }

    fun toggleTag(item: TagDictionaryItem) {
        _state.update { state ->
            val selected = state.selected.toMutableSet()
            if (selected.contains(item.id)) selected.remove(item.id)
            else if (selected.size < TAG_MAX) selected.add(item.id)
            else return@update state.copy(error = "最多选择 $TAG_MAX 个标签")
            state.copy(selected = selected, error = null)
        }
    }

    fun setValue(tagId: Long, value: String) {
        _state.update { state -> state.copy(values = state.values + (tagId to value), error = null) }
    }

    fun submit(prompt: FollowUpPrompt) {
        val state = _state.value
        val customerId = prompt.customerId
        if (customerId === null) {
            _state.update { it.copy(error = "该通话未关联客户，无法登记") }
            return
        }
        val invalid = validateRegistration(
            summary = state.summary,
            intention = state.intention,
            selected = state.selected,
            values = state.values,
            dictionary = state.dictionary,
        )
        if (invalid !== null) {
            _state.update { it.copy(error = invalid) }
            return
        }
        val tags = state.selected.map { id ->
            FollowUpTagInput(tagId = id, value = state.values[id]?.takeIf { it.isNotBlank() })
        }
        viewModelScope.launch {
            when (
                val result = repo.create(
                    FollowUpCreateRequest(
                        customerId = customerId,
                        callSessionId = prompt.callSessionId,
                        summary = state.summary.trim(),
                        intention = state.intention,
                        tags = tags,
                    ),
                )
            ) {
                is ApiResult.Success -> _state.update { it.copy(saved = true, error = null) }
                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(result.code)
                    _state.update {
                        it.copy(
                            error =
                                if (result.code == ErrorCodes.FOLLOW_UP_ALREADY_EXISTS) {
                                    "本次通话已登记，无需重复提交"
                                } else {
                                    ErrorCodes.describe(result.code, result.message)
                                },
                        )
                    }
                }

                is ApiResult.NetworkError -> _state.update { it.copy(error = "网络异常，登记未提交；可在通话记录中重试") }
            }
        }
    }
}

/** 有效沟通登记：通话上报成功后弹出，也可从通话记录手动进入。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FollowUpRegistrationScreen(
    prompt: FollowUpPrompt,
    onClose: () -> Unit,
    viewModel: FollowUpRegistrationViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsState()
    LaunchedEffect(Unit) { viewModel.load() }

    Column(modifier = androidx.compose.ui.Modifier.fillMaxWidth()) {
        TopAppBar(
            title = { Text("有效沟通登记") },
            actions = { IconButton(onClick = onClose) { Icon(Icons.Default.Close, "关闭") } },
        )
        state.error?.let { error ->
            Text(
                text = error,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
            )
        }
        if (state.saved) {
            Text(
                text = "登记成功，标签已计入客户轨迹",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(16.dp),
            )
            Button(onClick = onClose, modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                Text("完成")
            }
        } else {
        LazyColumn(modifier = Modifier.fillMaxWidth().weight(1f)) {
            item {
                OutlinedTextField(
                    value = state.summary,
                    onValueChange = viewModel::setSummary,
                    label = { Text("沟通小结（至少 $SUMMARY_MIN 字）") },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                    minLines = 3,
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text("意向", modifier = Modifier.padding(horizontal = 12.dp))
                Row(modifier = Modifier.padding(horizontal = 8.dp)) {
                    INTENTION_OPTIONS.forEach { (code, label) ->
                        TextButton(onClick = { viewModel.setIntention(code) }) {
                            Text(if (state.intention == code) "[$label]" else label)
                        }
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "业务标签（选 $TAG_MIN~$TAG_MAX 个，带值标签需填写内容）",
                    modifier = Modifier.padding(horizontal = 12.dp),
                )
            }
            items(state.dictionary, key = { it.id }) { item ->
                Card(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(8.dp)) {
                        Checkbox(
                            checked = state.selected.contains(item.id),
                            onCheckedChange = { viewModel.toggleTag(item) },
                        )
                        Text(text = item.tagName, modifier = Modifier.weight(1f))
                    }
                    if (state.selected.contains(item.id) && item.valueType == "TEXT") {
                        OutlinedTextField(
                            value = state.values[item.id] ?: "",
                            onValueChange = { viewModel.setValue(item.id, it) },
                            label = { Text(if (item.valueRequired == 1) "内容（必填）" else "内容（选填）") },
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                            singleLine = true,
                        )
                    }
                }
            }
        }
        Button(
            onClick = { viewModel.submit(prompt) },
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth().padding(12.dp),
        ) {
            Text("提交登记")
        }
        }
    }
}
