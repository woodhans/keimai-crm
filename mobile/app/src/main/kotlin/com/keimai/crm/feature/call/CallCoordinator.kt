package com.keimai.crm.feature.call

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.keimai.crm.core.config.AppConfig
import com.keimai.crm.core.crypto.ReportSigner
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.core.net.CallTokenResponse
import com.keimai.crm.core.net.SessionRefresher
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.time.TimeUtil
import com.keimai.crm.data.local.OpenCallSessionDao
import com.keimai.crm.data.local.OpenCallSessionEntity
import com.keimai.crm.data.queue.CallRecordingManager
import com.keimai.crm.data.queue.ReportQueue
import com.keimai.crm.data.queue.ReportUploader
import com.keimai.crm.data.repo.CallRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/** 拨号与采集的对外状态。 */
sealed interface CallUiState {
    data object Idle : CallUiState
    data class Dialing(val customerName: String) : CallUiState
    data class InCall(val customerName: String) : CallUiState
    data class Collected(val message: String) : CallUiState
    data class Failed(val message: String) : CallUiState
}

/**
 * 通话主链路：签发令牌 → 拨号 → 采集时长 → 组装上报 → 入离线队列。
 *
 * 采集双源（设计文档 §采集方案）：
 *   方案 A（主）= 系统 CallLog.DURATION；方案 B（校验）= OFFHOOK→IDLE 自计时。
 *   两者都在时以 A 为准，差值 ≤ 3 秒记 HIGH，否则 MEDIUM；只有其一记 MEDIUM。
 *
 * 进程被杀后靠 [recoverOpenSessions] 回补：令牌与快照已落 Room，重启后只需再读一次 CallLog。
 */
@Singleton
class CallCoordinator @Inject constructor(
    @ApplicationContext private val context: Context,
    private val calls: CallRepository,
    private val store: TokenStore,
    private val refresher: SessionRefresher,
    private val callLog: CallLogReader,
    private val watcher: CallStateWatcher,
    private val queue: ReportQueue,
    private val uploader: ReportUploader,
    private val recordings: CallRecordingManager,
    private val sessions: OpenCallSessionDao,
) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()

    private val _state = MutableStateFlow<CallUiState>(CallUiState.Idle)
    val state: StateFlow<CallUiState> = _state.asStateFlow()

    /** 待补传条数（UI 订阅）。 */
    val pendingCount: Flow<Int> = queue.pendingCount

    @Volatile
    private var active: ActiveCall? = null

    private data class ActiveCall(
        val session: OpenCallSessionEntity,
        val phonePlain: String,
        /** V2.3：本次实际拨打号码，通话结束后随上报回传并加密留存。 */
        val dialedPhone: String? = null,
        var answeredAtMs: Long? = null,
        var endedAtMs: Long? = null,
        /** 是否已观察到 RINGING/OFFHOOK；用于忽略 listen() 注册时的初始 IDLE。 */
        var sawActiveState: Boolean = false,
        /** 是否已观察到 OFFHOOK 后的 IDLE（通话真正结束）。 */
        var callEnded: Boolean = false,
        var observer: ContentObserver? = null,
        var resolving: Boolean = false,
    )

    // ---------------------------------------------------------------- 拨号

    /** V2.3：可指定客户资料中的某个号码；不传时服务端使用首号。CH-50：可传主卡/副卡来源。 */
    suspend fun dial(
        customerId: Long,
        customerName: String,
        phone: String? = null,
        phoneIndex: Int? = null,
        sourceSim: String? = null,
    ): ApiResult<Unit> = mutex.withLock {
        if (active != null) {
            return@withLock ApiResult.BizError(ErrorCodes.VALIDATION_FAILED, "已有通话进行中")
        }
        val issued = when (
            val result = calls.issueToken(customerId, phone, phoneIndex, sourceSim)
        ) {
            is ApiResult.Success -> result.data
            is ApiResult.BizError -> return@withLock result
            is ApiResult.NetworkError -> return@withLock result
        }
        startCall(issued.customerId ?: customerId, customerName, issued)
    }

    /** CH-49：拨号键盘手动输入号码直拨，复用同一令牌签发与通话采集链路。 */
    suspend fun dialManual(
        phone: String,
        sourceSim: String? = null,
    ): ApiResult<Unit> = mutex.withLock {
        if (active != null) {
            return@withLock ApiResult.BizError(ErrorCodes.VALIDATION_FAILED, "已有通话进行中")
        }
        val cleaned = phone.trim().replace(Regex("[\\s-]"), "")
        if (!Regex("^1[3-9]\\d{9}$").matches(cleaned)) {
            return@withLock ApiResult.BizError(ErrorCodes.VALIDATION_FAILED, "请输入正确的 11 位手机号")
        }
        val issued = when (
            val result = calls.issueToken(customerId = null, phone = cleaned, sourceSim = sourceSim)
        ) {
            is ApiResult.Success -> result.data
            is ApiResult.BizError -> return@withLock result
            is ApiResult.NetworkError -> return@withLock result
        }
        startCall(issued.customerId, cleaned, issued)
    }

    /** V2.3：通话记录续拨。历史记录无号码时服务端返回 NOT_FOUND。 */
    suspend fun redial(
        callSessionId: Long,
        customerId: Long?,
        customerName: String,
        sourceSim: String? = null,
    ): ApiResult<Unit> = mutex.withLock {
        if (active != null) {
            return@withLock ApiResult.BizError(ErrorCodes.VALIDATION_FAILED, "已有通话进行中")
        }
        if (customerId === null) {
            return@withLock ApiResult.BizError(ErrorCodes.NOT_FOUND, "历史通话无可用号码")
        }
        val issued = when (val result = calls.redial(callSessionId, sourceSim)) {
            is ApiResult.Success -> result.data
            is ApiResult.BizError -> return@withLock result
            is ApiResult.NetworkError -> return@withLock result
        }
        startCall(issued.customerId ?: customerId, customerName, issued)
    }

    /** 签发成功后启动拨号与采集；调用方必须持有 mutex。 */
    private suspend fun startCall(
        customerId: Long?,
        customerName: String,
        issued: CallTokenResponse,
    ): ApiResult<Unit> {
        val salesId = store.userId
            ?: return ApiResult.BizError(ErrorCodes.UNAUTHORIZED, "未登录")
        val now = System.currentTimeMillis()
        val row = OpenCallSessionEntity(
            clientRequestId = UUID.randomUUID().toString(),
            customerId = customerId,
            customerName = customerName,
            callToken = issued.callToken,
            phoneHash = issued.phoneHash,
            // 明文号码只留在内存；落盘仅留后四位用于匹配 CallLog。
            phoneTail = issued.phone.takeLast(4),
            salesId = salesId,
            deviceId = store.deviceId,
            dialAtMs = now,
            thresholdSnapshotSec = issued.thresholdSnapshotSec,
            thresholdLevel = issued.thresholdLevel,
            thresholdIssuedAt = issued.issuedAt,
            createdAtMs = now,
        )
        sessions.upsert(row)

        val call = ActiveCall(
            session = row,
            phonePlain = issued.phone,
            dialedPhone = issued.phone,
        )
        active = call
        startForegroundService()
        startStateWatcher(call)
        // CH-57：CallLog 变化不再无条件 resolve —— 拨号瞬间会先落一条 0 秒呼出行，
        // 过早收敛会把真实通话误报为 0 秒并中断录音/监听。
        call.observer = callLog.observe { scope.launch { onCallLogChanged(call) } }
        startWatchLoop(call)
        _state.value = CallUiState.Dialing(customerName)

        if (!launchDialer(issued.phone)) {
            cleanup(call, deleteSession = true)
            _state.value = CallUiState.Failed("无法唤起拨号界面")
            return ApiResult.BizError(ErrorCodes.INTERNAL_ERROR, "无法唤起拨号界面")
        }
        return ApiResult.Success(Unit)
    }

    private fun launchDialer(phone: String): Boolean {
        val uri = Uri.fromParts("tel", phone, null)
        val canCallDirectly = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CALL_PHONE,
        ) == PackageManager.PERMISSION_GRANTED
        // 无 CALL_PHONE 时降级为拨号盘预填：仍能通话，只是号码匹配退化为纯时间窗口。
        val intent = if (canCallDirectly) {
            Intent(Intent.ACTION_CALL, uri)
        } else {
            Intent(Intent.ACTION_DIAL, uri)
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching { context.startActivity(intent) }.isSuccess
    }

    private fun startStateWatcher(call: ActiveCall) {
        watcher.start { state ->
            when (state) {
                TelephonyManager.CALL_STATE_RINGING -> {
                    call.sawActiveState = true
                }

                TelephonyManager.CALL_STATE_OFFHOOK -> {
                    call.sawActiveState = true
                    if (call.answeredAtMs == null) call.answeredAtMs = System.currentTimeMillis()
                    // CH-56：接通即启动录音（在 IO 协程执行，避免阻塞电话状态回调）。
                    scope.launch { recordings.start(call.session.callToken) }
                    _state.value = CallUiState.InCall(call.session.customerName)
                }

                TelephonyManager.CALL_STATE_IDLE -> {
                    // PhoneStateListener 注册时会立即回调当前 IDLE，不能当成通话结束。
                    if (!call.sawActiveState) return@start
                    if (call.endedAtMs == null) call.endedAtMs = System.currentTimeMillis()
                    call.callEnded = true
                    scope.launch { resolve() }
                }
            }
        }
    }

    /** CallLog 变化仅在通话已结束或已录到正时长时才触发收敛。 */
    private suspend fun onCallLogChanged(call: ActiveCall) {
        if (active !== call || call.resolving) return
        val row = callLog.readLatestOutgoing(call.session.dialAtMs, call.session.phoneTail)
        if (call.callEnded || (row != null && row.durationSec > 0)) resolve()
    }

    /**
     * CH-57：通话期间轮询采集兜底。
     * 部分 ROM 的 CallLog 时长在挂断后才回填，且 PhoneStateListener 可能不回调 IDLE；
     * 「连续两次轮询到相同正时长」或「观察到 IDLE」才收敛，避免把进行中的通话截断为 0 秒。
     */
    private fun startWatchLoop(call: ActiveCall) {
        scope.launch {
            var lastPositiveSec: Int? = null
            val deadline = System.currentTimeMillis() + MAX_CALL_MONITOR_MS
            while (active === call && !call.resolving && System.currentTimeMillis() < deadline) {
                delay(WATCH_INTERVAL_MS)
                if (active !== call || call.resolving) break
                val row = callLog.readLatestOutgoing(call.session.dialAtMs, call.session.phoneTail)
                val timerSec = timerDurationSec(call)
                val posSec = listOfNotNull(
                    row?.durationSec?.takeIf { it > 0 },
                    timerSec?.takeIf { it > 0 },
                ).maxOrNull()
                if (call.callEnded || (posSec != null && posSec == lastPositiveSec)) {
                    resolve()
                    break
                }
                lastPositiveSec = posSec
            }
            if (active === call && !call.resolving) resolve()
        }
    }

    private fun startForegroundService() {
        runCatching {
            ContextCompat.startForegroundService(
                context,
                Intent(context, CallForegroundService::class.java),
            )
        }
    }

    // ---------------------------------------------------------------- 采集与上报

    /** 通话结束（IDLE / CallLog 变化 / 回到前台）后触发；幂等，重复触发只生效一次。 */
    suspend fun resolve() = mutex.withLock {
        val call = active ?: return@withLock
        if (call.resolving) return@withLock
        call.resolving = true
        try {
            // CH-56：先停止并封存录音，再上报通话；录音实测时长作为时长采集的第三来源。
            val recording = recordings.stop(call.session.callToken)
            val row = readCallLogWithRetry(call.session.dialAtMs, call.session.phoneTail)
            val timerSec = timerDurationSec(call)
                ?: recording?.durationSec?.takeIf { it > 0 }
            // CH-57：拨号瞬间 0 秒 CallLog 行不得提前结束采集；只有真正 IDLE 或采到正时长才上报。
            val effectiveSec = maxOf(row?.durationSec ?: 0, timerSec ?: 0)
            val elapsed = System.currentTimeMillis() - call.session.dialAtMs
            if (!call.callEnded && effectiveSec == 0 && elapsed < MAX_CALL_MONITOR_MS) return@withLock
            val collected = CallCollectDecider.decide(row, timerSec, call.session)
            // CH-54：未采集到 CallLog / 自计时（未接通、被拒、权限受限）时仍以 0 秒呼出上报，
            // 保证每次拨号都在「沟通记录」留痕（判定为无效沟通、不计绩效）。
            val effective = collected ?: CallReportFactory.fallbackUnconnected(System.currentTimeMillis())
            enqueue(call.session, effective, dialedPhone = call.dialedPhone)
            cleanup(call, deleteSession = true)
            _state.value = CallUiState.Collected(
                if (collected == null) {
                    "已记录本次呼叫（未接通/0 秒，不计绩效）"
                } else {
                    "已记录 ${TimeUtil.formatDuration(collected.durationSec)}（${collected.dataSource}，${collected.confidence}）"
                },
            )
        } finally {
            call.resolving = false
        }
    }

    /** App 回到前台时调用：兜底触发采集 + 主动补传 Room 队列。 */
    fun onAppResumed() {
        scope.launch {
            if (active != null) resolve()
            uploader.flushAndSchedule()
            recordings.flushPending()
        }
    }

    /** 冷启动回补：把上次没采集完的在途会话补上。 */
    suspend fun recoverOpenSessions() = mutex.withLock {
        if (active != null) return@withLock
        for (row in sessions.all()) {
            val callLogRow = callLog.readLatestOutgoing(row.dialAtMs, row.phoneTail)
            if (callLogRow == null) {
                // CH-55：超过保留窗口仍无 CallLog（未接通 / 权限受限 / 进程被杀）时，
                // 不再静默丢弃，而是补一条 0 秒呼出上报，保证沟通记录留痕。
                if (System.currentTimeMillis() - row.createdAtMs > STALE_SESSION_MS) {
                    enqueue(row, CallReportFactory.fallbackUnconnected(row.dialAtMs))
                    sessions.delete(row.clientRequestId)
                }
                continue
            }
            val collected = CallCollectDecider.decide(callLogRow, null, row) ?: continue
            enqueue(row, collected)
            sessions.delete(row.clientRequestId)
        }
    }

    /** 主动补传 Room 中积压的通话上报与录音（回到前台 / 「我的」页手动触发）。 */
    suspend fun flushPending() {
        uploader.flushAndSchedule()
        recordings.flushPending()
    }

    private suspend fun enqueue(
        session: OpenCallSessionEntity,
        collected: CollectedCall,
        dialedPhone: String? = null,
    ) {
        val key = signingKey()
        val request = CallReportFactory.build(
            session = session,
            collected = collected,
            appVersion = AppConfig.appVersion,
            signingKey = key,
            offline = !isOnline(),
            dialedPhone = dialedPhone,
        )
        queue.enqueue(request)
        // CH-55：前台直传优先，绕开国产 ROM 对 WorkManager 后台任务的限制。
        // 失败/离线仍留在 Room，由 Worker 与下次回到前台继续补传；dedupKey 保证幂等。
        uploader.flushAndSchedule()
    }

    /** 系统落通话记录有延迟：指数退避重试，而不是固定 sleep。 */
    private suspend fun readCallLogWithRetry(sinceMs: Long, phoneTail: String?): CallLogRow? {
        for (delayMs in RETRY_DELAYS_MS) {
            if (delayMs > 0) delay(delayMs)
            val row = callLog.readLatestOutgoing(sinceMs, phoneTail)
            if (row != null) return row
        }
        return null
    }

    private fun timerDurationSec(call: ActiveCall): Int? {
        val answered = call.answeredAtMs ?: return null
        val ended = call.endedAtMs ?: return null
        if (ended < answered) return null
        return ((ended - answered) / 1000L).toInt()
    }

    private suspend fun signingKey(): ByteArray {
        if (store.signNonce.isNullOrBlank()) refresher.fetchNonce()
        val nonce = store.signNonce?.takeIf { it.isNotBlank() } ?: FALLBACK_NONCE
        val salt = store.sessionSalt?.takeIf { it.isNotBlank() }
            ?: "${store.userId}|${store.deviceId}"
        return ReportSigner.deriveKey(nonce, salt)
    }

    private fun cleanup(call: ActiveCall, deleteSession: Boolean) {
        scope.launch { recordings.stop(call.session.callToken) }
        call.observer?.let { callLog.unregister(it) }
        watcher.stop()
        runCatching { context.stopService(Intent(context, CallForegroundService::class.java)) }
        if (deleteSession) {
            scope.launch { sessions.delete(call.session.clientRequestId) }
        }
        active = null
    }

    private fun isOnline(): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val network = manager.activeNetwork ?: return false
        val capabilities = manager.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    fun dismiss() {
        if (active == null) _state.value = CallUiState.Idle
    }

    private companion object {
        /** 指数退避（毫秒）：0 → 400 → 1000 → 2500 → 5000，覆盖系统落库延迟。 */
        val RETRY_DELAYS_MS = longArrayOf(0L, 400L, 1_000L, 2_500L, 5_000L)
        const val STALE_SESSION_MS = 30 * 60 * 1000L
        /** CH-57：通话采集轮询间隔与最长等待（覆盖长通话，超时后按 0 秒兜底收敛）。 */
        const val WATCH_INTERVAL_MS = 2_000L
        const val MAX_CALL_MONITOR_MS = 30 * 60 * 1000L
        /** nonce 拉取失败时的占位：服务端当前不校验 checksum（issues/003）。 */
        const val FALLBACK_NONCE = "km-nonce-unavailable"
    }
}
