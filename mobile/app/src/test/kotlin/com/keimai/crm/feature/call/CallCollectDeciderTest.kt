package com.keimai.crm.feature.call

import com.keimai.crm.data.local.OpenCallSessionEntity
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** CH-57：0 秒 CallLog 行不得覆盖真实自计时/录音时长。 */
class CallCollectDeciderTest {

    private val session = OpenCallSessionEntity(
        clientRequestId = "req-1",
        customerId = 12L,
        customerName = "测试客户",
        callToken = "tok-1",
        phoneHash = "a".repeat(64),
        phoneTail = "1234",
        salesId = 1L,
        deviceId = "dev-1",
        dialAtMs = 1_765_000_000_000L,
        thresholdSnapshotSec = 30,
        thresholdLevel = "L1",
        thresholdIssuedAt = "2026-12-29T10:00:00+08:00",
        createdAtMs = 1_765_000_000_000L,
    )

    private fun row(durationSec: Int) = CallLogRow(
        id = 1L,
        number = "13800001234",
        dateMs = 1_765_000_000_000L,
        durationSec = durationSec,
        type = 2, // OUTGOING_TYPE
        phoneAccountComponent = null,
    )

    @Test
    fun `CallLog 为 0 秒但自计时或录音为正时长时取正时长`() {
        val collected = CallCollectDecider.decide(row(0), 37, session)!!
        assertEquals(37, collected.durationSec)
        assertEquals(CallReportFactory.SOURCE_APP_TIMER, collected.dataSource)
        assertEquals(CallReportFactory.CONFIDENCE_MEDIUM, collected.confidence)
    }

    @Test
    fun `CallLog 与自计时一致时判 HIGH 并以 CallLog 为准`() {
        val collected = CallCollectDecider.decide(row(42), 43, session)!!
        assertEquals(42, collected.durationSec)
        assertEquals(CallReportFactory.SOURCE_CALLLOG, collected.dataSource)
        assertEquals(CallReportFactory.CONFIDENCE_HIGH, collected.confidence)
    }

    @Test
    fun `CallLog 与自计时均为 0 时仍保留 0 秒低置信度留痕`() {
        val collected = CallCollectDecider.decide(row(0), 0, session)!!
        assertEquals(0, collected.durationSec)
        assertEquals(CallReportFactory.CONFIDENCE_LOW, collected.confidence)
    }
}
