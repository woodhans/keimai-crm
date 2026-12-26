package com.keimai.crm.feature.call

import com.keimai.crm.core.crypto.CanonicalReport
import com.keimai.crm.core.crypto.ReportSigner
import com.keimai.crm.core.net.CallReportRequest
import com.keimai.crm.core.time.TimeUtil
import com.keimai.crm.data.local.OpenCallSessionEntity
import java.util.UUID

/** 采集到的通话事实（尚未签名）。 */
data class CollectedCall(
    val callDateMs: Long,
    val durationSec: Int,
    val direction: String,
    val dataSource: String,
    val confidence: String,
)

/**
 * 组装 24 字段上报体。
 *
 * 关键约束：
 * - `thresholdIssuedAt` 必须是签发响应里的**原始字符串**，逐字回带，否则 40914；
 * - `phoneHash` 必须是签发响应里的权威盲索引，否则 40913；
 * - `belongMonth` 必须等于服务端按 callDateMs(+08:00) 算出的月份，否则 42201；
 * - dedupKey / checksum 按 shared 权威算法生成（见 ReportSigner）。
 */
object CallReportFactory {

    fun build(
        session: OpenCallSessionEntity,
        collected: CollectedCall,
        appVersion: String,
        signingKey: ByteArray,
        offline: Boolean,
        dialedPhone: String? = null,
    ): CallReportRequest {
        val canonical = CanonicalReport(
            callDateMs = collected.callDateMs,
            callToken = session.callToken,
            customerId = session.customerId,
            dataSource = collected.dataSource,
            deviceId = session.deviceId,
            direction = collected.direction,
            durationSec = collected.durationSec,
            offline = offline,
            phoneHash = session.phoneHash,
            salesId = session.salesId,
        )
        return CallReportRequest(
            callToken = session.callToken,
            salesId = session.salesId,
            customerId = session.customerId,
            phoneHash = session.phoneHash,
            callDateMs = collected.callDateMs,
            durationSec = collected.durationSec,
            direction = collected.direction,
            dataSource = collected.dataSource,
            deviceId = session.deviceId,
            offline = offline,
            dialAt = TimeUtil.isoOffset(collected.callDateMs),
            belongMonth = TimeUtil.belongMonth(collected.callDateMs),
            thresholdSnapshotSec = session.thresholdSnapshotSec,
            thresholdLevel = session.thresholdLevel,
            thresholdIssuedAt = session.thresholdIssuedAt,
            confidence = collected.confidence,
            reviewStatus = REVIEW_STATUS_NONE,
            queueType = QUEUE_TYPE_NORMAL,
            reasonCode = null,
            // 是否计入绩效由服务端 judgeCall 权威判定，端侧不预判。
            isCountedPerformance = false,
            dedupKey = ReportSigner.buildDedupKey(
                salesId = session.salesId,
                phoneHash = session.phoneHash,
                callDateMs = collected.callDateMs,
                durationSec = collected.durationSec,
            ),
            checksum = ReportSigner.computeChecksum(canonical, signingKey),
            dialedPhone = dialedPhone,
            reportedAt = TimeUtil.nowIsoOffset(),
            appVersion = appVersion,
            clientRequestId = UUID.randomUUID().toString(),
        )
    }

    const val REVIEW_STATUS_NONE = "NONE"
    const val QUEUE_TYPE_NORMAL = "NORMAL"

    const val DIRECTION_OUTGOING = "OUTGOING"
    const val DIRECTION_INCOMING = "INCOMING"
    const val DIRECTION_MISSED = "MISSED"

    const val SOURCE_CALLLOG = "CALLLOG_ANDROID"
    const val SOURCE_APP_TIMER = "APP_TIMER_ANDROID"

    const val CONFIDENCE_HIGH = "HIGH"
    const val CONFIDENCE_MEDIUM = "MEDIUM"
    const val CONFIDENCE_LOW = "LOW"

    /** CH-54：未采集到 CallLog / 自计时时的 0 秒呼出兜底，保证沟通记录留痕。 */
    fun fallbackUnconnected(nowMs: Long): CollectedCall = CollectedCall(
        callDateMs = nowMs,
        durationSec = 0,
        direction = DIRECTION_OUTGOING,
        dataSource = SOURCE_APP_TIMER,
        confidence = CONFIDENCE_LOW,
    )
}
