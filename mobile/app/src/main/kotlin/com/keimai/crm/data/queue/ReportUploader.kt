package com.keimai.crm.data.queue

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.data.repo.CallRepository
import com.keimai.crm.feature.followup.FollowUpPrompt
import com.keimai.crm.feature.followup.FollowUpPromptBus
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 通话上报统一执行器（CH-55）。
 *
 * CH-54 及以前唯一上传通道是 WorkManager 后台 Worker；国产 ROM 的省电限制、
 * 唯一任务卡住或后台进程被杀都会导致 Room 队列积压，真实通话一条都不上报。
 * 现在统一为「前台直传优先 + WorkManager 后台兜底」：
 * - 通话采集完成在当前 IO 协程直接 [flush]，在线时立刻发出 POST /calls/report；
 * - 失败/离线仍留在 Room，按 dedupKey 幂等重试，由 Worker 与回到前台时继续补传。
 */
@Singleton
class ReportUploader @Inject constructor(
    private val queue: ReportQueue,
    private val calls: CallRepository,
    private val followUpPrompt: FollowUpPromptBus,
    private val recordings: CallRecordingManager,
) {

    private val mutex = Mutex()

    /** 逐条上传 Room 队列；返回 true 表示无待重试项。 */
    suspend fun flush(): Boolean = mutex.withLock {
        val pending = queue.all()
        if (pending.isEmpty()) return@withLock true

        var needRetry = false
        for (row in pending) {
            when (val result = calls.report(row.toRequest())) {
                is ApiResult.Success -> {
                    // CH-56：通话入账后立刻上传该通录音；dedupKey 保证重复上报幂等。
                    recordings.uploadIfPresent(row.callToken, result.data.callSessionId)
                    // 有效通话（判定在服务端）入账后提示登记；重复上报也只弹一次。
                    if (result.data.isValid && row.customerId != null) {
                        followUpPrompt.emit(
                            FollowUpPrompt(
                                callSessionId = result.data.callSessionId,
                                customerId = row.customerId,
                                dialAt = row.dialAt,
                            ),
                        )
                    }
                    queue.remove(row.dedupKey)
                }

                is ApiResult.BizError -> {
                    if (ErrorCodes.isPermanent(result.code)) {
                        queue.remove(row.dedupKey)
                    } else {
                        queue.markAttempt(row.dedupKey, "code=${result.code} ${result.message}")
                        needRetry = true
                    }
                }

                is ApiResult.NetworkError -> {
                    queue.markAttempt(row.dedupKey, result.cause.message)
                    needRetry = true
                }
            }
        }
        !needRetry
    }

    /** 前台直传；仍有失败时安排 WorkManager 兜底补传。 */
    suspend fun flushAndSchedule() {
        if (!flush()) queue.scheduleUpload()
    }
}
