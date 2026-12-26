package com.keimai.crm.feature.call

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** CH-54：未采集到通话记录时的 0 秒呼出兜底契约。 */
class CallReportFactoryTest {

    @Test
    fun fallbackUnconnected_keepsZeroDurationAndOutgoingDirection() {
        val collected = CallReportFactory.fallbackUnconnected(1_765_000_000_000L)
        assertEquals(1_765_000_000_000L, collected.callDateMs)
        assertEquals(0, collected.durationSec)
        assertEquals("OUTGOING", collected.direction)
        assertEquals("APP_TIMER_ANDROID", collected.dataSource)
        assertEquals("LOW", collected.confidence)
    }
}
