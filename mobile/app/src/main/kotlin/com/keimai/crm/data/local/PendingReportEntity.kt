package com.keimai.crm.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey
import com.keimai.crm.core.net.CallReportRequest

/**
 * 待上报通话记录（离线补传队列）。
 *
 * 主键是 dedupKey —— 与服务端 call_session.uk_dedup 同一口径，
 * 重复入队天然幂等，服务端重复上报也只返回既有记录、不二次入账。
 *
 * 隐私：只存 phoneHash，**不存明文号码**。
 */
@Entity(tableName = "pending_call_report")
data class PendingReportEntity(
    @PrimaryKey
    @ColumnInfo(name = "dedup_key") val dedupKey: String,
    @ColumnInfo(name = "call_token") val callToken: String,
    @ColumnInfo(name = "sales_id") val salesId: Long,
    @ColumnInfo(name = "customer_id") val customerId: Long?,
    @ColumnInfo(name = "phone_hash") val phoneHash: String,
    @ColumnInfo(name = "call_date_ms") val callDateMs: Long,
    @ColumnInfo(name = "duration_sec") val durationSec: Int,
    val direction: String,
    @ColumnInfo(name = "data_source") val dataSource: String,
    @ColumnInfo(name = "device_id") val deviceId: String,
    val offline: Boolean,
    @ColumnInfo(name = "dial_at") val dialAt: String,
    @ColumnInfo(name = "belong_month") val belongMonth: String,
    @ColumnInfo(name = "threshold_snapshot_sec") val thresholdSnapshotSec: Int,
    @ColumnInfo(name = "threshold_level") val thresholdLevel: String,
    @ColumnInfo(name = "threshold_issued_at") val thresholdIssuedAt: String,
    val confidence: String,
    @ColumnInfo(name = "review_status") val reviewStatus: String,
    @ColumnInfo(name = "queue_type") val queueType: String,
    @ColumnInfo(name = "reason_code") val reasonCode: String?,
    @ColumnInfo(name = "is_counted_performance") val isCountedPerformance: Boolean,
    val checksum: String,
    @ColumnInfo(name = "reported_at") val reportedAt: String,
    @ColumnInfo(name = "app_version") val appVersion: String,
    @ColumnInfo(name = "client_request_id") val clientRequestId: String,
    @ColumnInfo(name = "attempt_count") val attemptCount: Int = 0,
    @ColumnInfo(name = "last_error") val lastError: String? = null,
    @ColumnInfo(name = "created_at_ms") val createdAtMs: Long,
) {
    fun toRequest(): CallReportRequest = CallReportRequest(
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
        dedupKey = dedupKey,
        checksum = checksum,
        reportedAt = reportedAt,
        appVersion = appVersion,
        clientRequestId = clientRequestId,
    )
}
