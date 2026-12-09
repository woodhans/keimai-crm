package com.keimai.crm.core.crypto

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * 跨语言一致性向量（与 packages/shared 的 CANONICAL_TEST_VECTORS / DEDUP_TEST_VECTORS 逐字相同）。
 * 这些值由 Node 与 Python 两侧独立算出，端侧实现必须完全一致。
 */
class ReportSignerTest {

    private val nonce = "km-test-nonce-2.1.0-fixed"
    private val salt = "km-test-salt-2.1.0-fixed"

    private val vector1 = CanonicalReport(
        callDateMs = 1730000000123L,
        callToken = "tk-20261112-0001",
        customerId = 2001L,
        dataSource = "CALLLOG_ANDROID",
        deviceId = "dev-pixel-001",
        direction = "OUTGOING",
        durationSec = 45,
        offline = false,
        phoneHash = "a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718",
        salesId = 1001L,
    )

    private val vector2 = CanonicalReport(
        callDateMs = 1765000000456L,
        callToken = "tk-20261206-0002",
        customerId = null,
        dataSource = "APP_TIMER_ANDROID",
        deviceId = "dev-pixel-002",
        direction = "INCOMING",
        durationSec = 180,
        offline = true,
        phoneHash = "0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978",
        salesId = 2048L,
    )

    @Test
    fun `canonical 字段顺序必须为 ASCII 升序`() {
        assertTrue(ReportSigner.isCanonicalOrderValid())
    }

    @Test
    fun `canonical 字符串与向量 1 一致`() {
        val expected = "callDateMs=1730000000123|callToken=tk-20261112-0001|customerId=2001|" +
            "dataSource=CALLLOG_ANDROID|deviceId=dev-pixel-001|direction=OUTGOING|durationSec=45|" +
            "offline=false|phoneHash=a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718|" +
            "salesId=1001"
        assertEquals(expected, ReportSigner.buildCanonicalString(vector1))
    }

    @Test
    fun `canonical 字符串与向量 2 一致（customerId 为空串）`() {
        val expected = "callDateMs=1765000000456|callToken=tk-20261206-0002|customerId=|" +
            "dataSource=APP_TIMER_ANDROID|deviceId=dev-pixel-002|direction=INCOMING|durationSec=180|" +
            "offline=true|phoneHash=0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978|" +
            "salesId=2048"
        assertEquals(expected, ReportSigner.buildCanonicalString(vector2))
    }

    @Test
    fun `checksum 与向量 1 一致`() {
        val key = ReportSigner.deriveKey(nonce, salt)
        assertEquals(32, key.size)
        assertEquals(
            "271549b337e287a0270dbac8384280545f7350335aae17600ab623555c62d465",
            ReportSigner.computeChecksum(vector1, key),
        )
    }

    @Test
    fun `checksum 与向量 2 一致`() {
        val key = ReportSigner.deriveKey(nonce, salt)
        assertEquals(
            "65d93558182f5c3c21b85091476f467cff6e9c785bb9fecdc77370c3c2e34958",
            ReportSigner.computeChecksum(vector2, key),
        )
    }

    @Test
    fun `dedupKey 与向量一致`() {
        assertEquals(
            "25ba374134b2becb3cb1b9d7960af7be536c2e6bb18120a24bc3b92abbed7c69",
            ReportSigner.buildDedupKey(
                salesId = 1001L,
                phoneHash = "a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718",
                callDateMs = 1730000000123L,
                durationSec = 45,
            ),
        )
        assertEquals(
            "298182378bad0092d0c03940862f941fd1013a2c93b83c2b408d52fbf14c3823",
            ReportSigner.buildDedupKey(
                salesId = 2048L,
                phoneHash = "0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978",
                callDateMs = 1765000000456L,
                durationSec = 180,
            ),
        )
    }

    @Test
    fun `号码归一化与 shared 一致`() {
        assertEquals("13812342337", ReportSigner.normalizePhoneForHash(" 138-1234-2337 "))
        assertEquals("13812342337", ReportSigner.normalizePhoneForHash("+86 138 1234 2337"))
        assertEquals("13812342337", ReportSigner.normalizePhoneForHash("8613812342337"))
        // 长度不足 11 位时不剥 86 前缀
        assertEquals("8612345", ReportSigner.normalizePhoneForHash("8612345"))
    }

    @Test
    fun `sha256Hex 与 dedup 向量同源`() {
        assertEquals(
            ReportSigner.buildDedupKey(1001L, vector1.phoneHash, 1730000000123L, 45),
            ReportSigner.sha256Hex("1001|${vector1.phoneHash}|1730000000123|45"),
        )
    }
}
