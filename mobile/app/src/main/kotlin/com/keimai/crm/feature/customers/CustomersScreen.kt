package com.keimai.crm.feature.customers

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.CustomerListItemDto
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.clearIfUnauthorized
import com.keimai.crm.data.repo.CustomerFilters
import com.keimai.crm.data.repo.CustomerRepository
import com.keimai.crm.ui.common.Dict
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

/** 总页数：向上取整，空列表也保留 1 页，供 UI 直接展示第 1/N 页。 */
internal fun totalPages(total: Int, pageSize: Int): Int =
    if (total <= 0) 1 else (total + pageSize - 1) / pageSize

@HiltViewModel
class CustomersViewModel @Inject constructor(
    private val repo: CustomerRepository,
    private val store: TokenStore,
) : ViewModel() {

    data class UiState(
        val pool: Boolean = false,
        val loading: Boolean = false,
        val items: List<CustomerListItemDto> = emptyList(),
        /** 服务端分页 total：客户总数不能用当前页条数代替。 */
        val total: Int = 0,
        /** 公共池当前页（1-based）；我的客户不分页，恒为 1。 */
        val page: Int = 1,
        val error: String? = null,
        val claimingId: Long? = null,
        val notice: String? = null,
        /** V2.2 公共池筛选条件；我的客户不展示筛选入口。 */
        val nameFilter: String = "",
        val addressFilter: String = "",
        val industryFilter: String = "",
        /** CH-51：所属行业去重下拉选项。 */
        val industries: List<String> = emptyList(),
        val industryMenuExpanded: Boolean = false,
    ) {
        /** 总页数；无数据时至少 1 页。 */
        val totalPages: Int
            get() = totalPages(total, PAGE_SIZE)
    }

    companion object {
        private const val PAGE_SIZE = 50
    }

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        load(false, 1)
        refreshIndustries()
    }

    /** CH-51：从 GET /customers/industries 拉取去重后的所属行业下拉列表。 */
    fun refreshIndustries() {
        viewModelScope.launch {
            when (val result = repo.industries()) {
                is ApiResult.Success -> _state.update { it.copy(industries = result.data.items) }
                is ApiResult.BizError -> Unit
                is ApiResult.NetworkError -> Unit
            }
        }
    }

    fun switchTab(pool: Boolean) {
        if (_state.value.pool == pool) return
        _state.update { it.copy(pool = pool, items = emptyList(), total = 0, page = 1) }
        load(pool, 1)
    }

    fun refresh() {
        load(_state.value.pool, _state.value.page)
        refreshIndustries()
    }

    /** 公共池翻页；边界由 UI 侧按钮 enabled 控制，这里再兜一层。 */
    fun goPage(page: Int) {
        val target = page.coerceIn(1, _state.value.totalPages)
        if (target == _state.value.page) return
        _state.update { it.copy(page = target) }
        load(_state.value.pool, target)
    }

    fun clearNotice() = _state.update { it.copy(notice = null) }

    fun setNameFilter(value: String) {
        _state.update { it.copy(nameFilter = value, page = 1) }
        load(_state.value.pool, 1)
    }

    fun setAddressFilter(value: String) {
        _state.update { it.copy(addressFilter = value, page = 1) }
        load(_state.value.pool, 1)
    }

    fun setIndustryFilter(value: String) {
        _state.update { it.copy(industryFilter = value, industryMenuExpanded = false, page = 1) }
        load(_state.value.pool, 1)
    }

    fun setIndustryMenuExpanded(expanded: Boolean) {
        _state.update { it.copy(industryMenuExpanded = expanded) }
    }

    /** 抢领必须回传列表里的 version（乐观锁），否则服务端 40910。 */
    fun claim(item: CustomerListItemDto) {
        _state.update { it.copy(claimingId = item.id) }
        viewModelScope.launch {
            when (val result = repo.claim(item.id, item.version)) {
                is ApiResult.Success -> {
                    _state.update { it.copy(claimingId = null, notice = "抢领成功：${item.name}") }
                    load(_state.value.pool, _state.value.page)
                }

                is ApiResult.BizError -> {
                    store.clearIfUnauthorized(result.code)
                    _state.update {
                        it.copy(claimingId = null, notice = ErrorCodes.describe(result.code, result.message))
                    }
                }

                is ApiResult.NetworkError -> _state.update {
                    it.copy(claimingId = null, notice = "网络异常，抢领未提交")
                }
            }
        }
    }

    private fun load(pool: Boolean, page: Int) {
        _state.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            val state = _state.value
            val filters = CustomerFilters(
                keyword = state.nameFilter.trim().ifEmpty { null },
                registeredAddress = state.addressFilter.trim().ifEmpty { null },
                industry = state.industryFilter.trim().ifEmpty { null },
            )
            val result = if (pool) {
                repo.pool(page = page, pageSize = PAGE_SIZE, filters = filters)
            } else {
                repo.myCustomers(page = page, pageSize = PAGE_SIZE)
            }
            when (result) {
                is ApiResult.Success -> _state.update {
                    it.copy(loading = false, items = result.data.items, total = result.data.total)
                }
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CustomersScreen(
    onOpen: (Long) -> Unit,
    viewModel: CustomersViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsState()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(state.notice) {
        val text = state.notice ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.clearNotice()
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize()) {
            TabRow(selectedTabIndex = if (state.pool) 1 else 0) {
                Tab(
                    selected = !state.pool,
                    onClick = { viewModel.switchTab(false) },
                    text = { Text("我的客户") },
                )
                Tab(
                    selected = state.pool,
                    onClick = { viewModel.switchTab(true) },
                    text = { Text("公共池") },
                )
            }

            if (state.pool) {
                Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                    OutlinedTextField(
                        value = state.nameFilter,
                        onValueChange = viewModel::setNameFilter,
                        label = { Text("姓名") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = state.addressFilter,
                        onValueChange = viewModel::setAddressFilter,
                        label = { Text("公司地址") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    ExposedDropdownMenuBox(
                        expanded = state.industryMenuExpanded,
                        onExpandedChange = viewModel::setIndustryMenuExpanded,
                    ) {
                        OutlinedTextField(
                            value = state.industryFilter,
                            onValueChange = {},
                            readOnly = true,
                            label = { Text("所属行业") },
                            trailingIcon = {
                                ExposedDropdownMenuDefaults.TrailingIcon(
                                    expanded = state.industryMenuExpanded,
                                )
                            },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().menuAnchor(),
                        )
                        ExposedDropdownMenu(
                            expanded = state.industryMenuExpanded,
                            onDismissRequest = { viewModel.setIndustryMenuExpanded(false) },
                        ) {
                            DropdownMenuItem(
                                text = { Text("全部行业") },
                                onClick = { viewModel.setIndustryFilter("") },
                            )
                            state.industries.forEach { industry ->
                                DropdownMenuItem(
                                    text = { Text(industry) },
                                    onClick = { viewModel.setIndustryFilter(industry) },
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = if (state.pool) {
                        "公共池 ${state.total} 位 · 第 ${state.page}/${state.totalPages} 页"
                    } else {
                        "共 ${state.total} 位客户"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                if (state.pool) {
                    IconButton(
                        onClick = { viewModel.goPage(state.page - 1) },
                        enabled = state.page > 1 && !state.loading,
                    ) {
                        Text("‹", style = MaterialTheme.typography.titleLarge)
                    }
                    IconButton(
                        onClick = { viewModel.goPage(state.page + 1) },
                        enabled = state.page < state.totalPages && !state.loading,
                    ) {
                        Text("›", style = MaterialTheme.typography.titleLarge)
                    }
                }
                IconButton(onClick = viewModel::refresh) {
                    Icon(imageVector = Icons.Default.Refresh, contentDescription = "刷新")
                }
            }

            Box(modifier = Modifier.weight(1f)) {
                val error = state.error
                when {
                    state.loading && state.items.isEmpty() -> LoadingBox()
                    error != null && state.items.isEmpty() -> MessageBox(error, "重试", viewModel::refresh)
                    state.items.isEmpty() -> MessageBox(if (state.pool) "公共池暂无客户" else "暂无客户")
                    else -> LazyColumn(modifier = Modifier.fillMaxSize()) {
                        items(state.items, key = { it.id }) { item ->
                            CustomerRow(
                                item = item,
                                pool = state.pool,
                                claiming = state.claimingId == item.id,
                                onOpen = { onOpen(item.id) },
                                onClaim = { viewModel.claim(item) },
                            )
                        }
                    }
                }
            }
        }

        SnackbarHost(
            hostState = snackbar,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
    }
}

@Composable
private fun CustomerRow(
    item: CustomerListItemDto,
    pool: Boolean,
    claiming: Boolean,
    onOpen: () -> Unit,
    onClaim: () -> Unit,
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .clickable(onClick = onOpen),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = item.name,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f),
                )
                StatusTag(Dict.customerStatus(item.status), Dict.statusColor(item.status))
            }

            val phones = item.phones.ifEmpty { listOf(item.phoneMask) }
            phones.forEachIndexed { index, phone ->
                Text(
                    text = "手机号${index + 1}：$phone",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            if (!item.industry.isNullOrBlank()) {
                Text(
                    text = "所属行业：${item.industry}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            if (!item.registeredAddress.isNullOrBlank()) {
                Text(
                    text = "公司地址：${item.registeredAddress}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "业务员：${item.ownerName ?: "未分配"}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                if (pool) {
                    Button(onClick = onClaim, enabled = !claiming) {
                        Text(if (claiming) "抢领中…" else "抢领")
                    }
                } else {
                    StatusTag(Dict.poolStatus(item.poolStatus), Dict.statusColor(item.poolStatus))
                }
            }
        }
    }
}
