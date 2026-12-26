package com.keimai.crm.data.queue

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.keimai.crm.core.net.CallReportRequest
import com.keimai.crm.data.local.PendingReportDao
import com.keimai.crm.data.local.PendingReportEntity
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 离线补传队列。
 *
 * 采集到通话结果后先落 Room，再由 WorkManager 在有网时补传；
 * 上报失败不丢数据，按 dedupKey 幂等重试（服务端重复上报只返回既有记录）。
 */
@Singleton
class ReportQueue @Inject constructor(
    @ApplicationContext private val context: Context,
    private val dao: PendingReportDao,
) {

    /** 待补传条数，UI 直接订阅。 */
    val pendingCount: Flow<Int> = dao.observeCount()

    suspend fun enqueue(request: CallReportRequest) {
        dao.insert(request.toEntity())
        scheduleUpload()
    }

    suspend fun all(): List<PendingReportEntity> = dao.all()

    suspend fun remove(dedupKey: String) = dao.delete(dedupKey)

    suspend fun markAttempt(dedupKey: String, error: String?) = dao.markAttempt(dedupKey, error)

    /**
     * 触发一次后台补传。
     *
     * CH-55：改用 APPEND_OR_REPLACE —— 旧的 KEEP 策略一旦某个唯一任务卡在
     * PENDING/RUNNING（国产 ROM 省电限制等），后续所有入队都会被静默忽略。
     * 新任务替换旧任务后，Room 队列里所有未上报记录都会被重新 drain。
     */
    fun scheduleUpload() {
        val request = OneTimeWorkRequestBuilder<ReportUploadWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build(),
            )
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }

    private fun CallReportRequest.toEntity(): PendingReportEntity = PendingReportEntity(
        dedupKey = dedupKey,
        callToken = callToken,
        salesId = salesId,
        customerId = customerId,
        phoneHash = phoneHash,
        callDateMs = callDateMs,
        durationSec = durationSec,
        direction = direction,
        dataSource = dataSource,
        deviceId = deviceId,
        offline = offline,
        dialAt = dialAt,
        belongMonth = belongMonth,
        thresholdSnapshotSec = thresholdSnapshotSec,
        thresholdLevel = thresholdLevel,
        thresholdIssuedAt = thresholdIssuedAt,
        confidence = confidence,
        reviewStatus = reviewStatus,
        queueType = queueType,
        reasonCode = reasonCode,
        isCountedPerformance = isCountedPerformance,
        checksum = checksum,
        reportedAt = reportedAt,
        appVersion = appVersion,
        clientRequestId = clientRequestId,
        createdAtMs = System.currentTimeMillis(),
    )

    companion object {
        const val WORK_NAME = "km-call-report-upload"
    }
}
