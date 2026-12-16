package com.keimai.crm.data.queue

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.data.repo.CallRepository
import com.keimai.crm.feature.followup.FollowUpPrompt
import com.keimai.crm.feature.followup.FollowUpPromptBus
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject

/**
 * 补传队列执行器。
 *
 * - 成功 → 出队；
 * - 永久性业务错误（令牌失效、快照不一致、校验失败等）→ 直接出队，重试永远不会成功；
 * - 其余（网络、5xx、限流、401）→ 记一次尝试并让 WorkManager 退避重试。
 *
 * 重试次数用尽后返回 failure：记录仍留在 Room，下次 App 启动或新通话入队时会再次触发。
 */
@HiltWorker
class ReportUploadWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted params: WorkerParameters,
    private val queue: ReportQueue,
    private val calls: CallRepository,
    private val followUpPrompt: FollowUpPromptBus,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val pending = queue.all()
        if (pending.isEmpty()) return Result.success()

        var needRetry = false
        for (row in pending) {
            when (val result = calls.report(row.toRequest())) {
                is ApiResult.Success -> {
                    // 有效通话（判定在服务端）入账后提示登记；重复上报也只弹一次。
                    if (result.data.isValid && row.customerId !== null) {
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

        return when {
            !needRetry -> Result.success()
            runAttemptCount >= MAX_ATTEMPTS -> Result.failure()
            else -> Result.retry()
        }
    }

    private companion object {
        const val MAX_ATTEMPTS = 8
    }
}
