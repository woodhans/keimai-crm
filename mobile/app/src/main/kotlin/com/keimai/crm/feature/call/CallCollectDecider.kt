package com.keimai.crm.feature.call

import android.provider.CallLog
import com.keimai.crm.data.local.OpenCallSessionEntity
import kotlin.math.abs

/**
 * CH-57：通话时长采集裁决（纯逻辑，便于单测）。
 *
 * 系统 CallLog 在拨号瞬间可能先落一条 duration=0 的呼出行，接通后才回填真实时长；
 * 自计时（PhoneStateListener）与录音时长作为有效补充，绝不因先读到 0 秒 CallLog 行
 * 就把真实通话判成 0 秒。
 */
object CallCollectDecider {

    private const val CROSS_CHECK_TOLERANCE_SEC = 3

    fun decide(
        row: CallLogRow?,
        timerSec: Int?,
        session: OpenCallSessionEntity,
    ): CollectedCall? {
        if (row == null && timerSec == null) return null
        val direction = when (row?.type) {
            CallLog.Calls.INCOMING_TYPE -> CallReportFactory.DIRECTION_INCOMING
            CallLog.Calls.MISSED_TYPE -> CallReportFactory.DIRECTION_MISSED
            else -> CallReportFactory.DIRECTION_OUTGOING
        }
        val callLogSec = row?.durationSec ?: 0
        val timerOnlySec = timerSec ?: 0
        return when {
            callLogSec > 0 && timerOnlySec > 0 -> CollectedCall(
                callDateMs = row!!.dateMs,
                durationSec = callLogSec,
                direction = direction,
                dataSource = CallReportFactory.SOURCE_CALLLOG,
                confidence = if (abs(callLogSec - timerOnlySec) <= CROSS_CHECK_TOLERANCE_SEC) {
                    CallReportFactory.CONFIDENCE_HIGH
                } else {
                    CallReportFactory.CONFIDENCE_MEDIUM
                },
            )

            callLogSec > 0 -> CollectedCall(
                callDateMs = row!!.dateMs,
                durationSec = callLogSec,
                direction = direction,
                dataSource = CallReportFactory.SOURCE_CALLLOG,
                confidence = CallReportFactory.CONFIDENCE_MEDIUM,
            )

            timerOnlySec > 0 -> CollectedCall(
                callDateMs = row?.dateMs ?: session.dialAtMs,
                durationSec = timerOnlySec,
                direction = direction,
                dataSource = CallReportFactory.SOURCE_APP_TIMER,
                confidence = CallReportFactory.CONFIDENCE_MEDIUM,
            )

            else -> CollectedCall(
                callDateMs = row?.dateMs ?: session.dialAtMs,
                durationSec = 0,
                direction = direction,
                dataSource = if (row != null) {
                    CallReportFactory.SOURCE_CALLLOG
                } else {
                    CallReportFactory.SOURCE_APP_TIMER
                },
                confidence = CallReportFactory.CONFIDENCE_LOW,
            )
        }
    }
}
