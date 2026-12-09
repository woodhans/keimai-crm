package com.keimai.crm.core.crypto

import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * canonical 拼接输入，与 packages/shared/src/utils/canonical.util.ts 的 CanonicalReport 逐字段对应。
 */
data class CanonicalReport(
    val callDateMs: Long,
    val callToken: String,
    val customerId: Long?,
    val dataSource: String,
    val deviceId: String,
    val direction: String,
    val durationSec: Int,
    val offline: Boolean,
    val phoneHash: String,
    val salesId: Long,
)

/**
 * 上报报文签名与去重键。
 *
 * 与服务端 shared 包**逐字节等价**（tests/test_algorithm_vectors.py 同一组向量）：
 *   canonical = 固定 ASCII 升序字段以 "field=value" 用 | 连接（null→空串，bool→true/false）
 *   derivedKey = HKDF-SHA256(ikm = signNonce, salt = sessionSalt, info = "km/call-report/v2.1", L = 32)
 *   checksum  = HMAC-SHA256(derivedKey, canonical).hex
 *   dedupKey  = SHA256( salesId | phoneHash | callDateMs | durationSec ).hex
 *
 * 服务端当前不校验 checksum（issues/003），但端侧仍按权威算法实现，后端开启校验时零改动。
 */
object ReportSigner {

    const val SIGNING_KEY_INFO: String = "km/call-report/v2.1"
    const val SIGNING_KEY_LENGTH_BYTES: Int = 32
    const val FIELD_SEPARATOR: String = "|"
    const val DEDUP_SEPARATOR: String = "|"

    private val HEX64 = Regex("^[0-9a-f]{64}$")

    /** 固定顺序，禁止依赖 JSON 序列化顺序。 */
    val CANONICAL_FIELDS: List<String> = listOf(
        "callDateMs",
        "callToken",
        "customerId",
        "dataSource",
        "deviceId",
        "direction",
        "durationSec",
        "offline",
        "phoneHash",
        "salesId",
    )

    fun isCanonicalOrderValid(): Boolean = CANONICAL_FIELDS == CANONICAL_FIELDS.sorted()

    fun buildCanonicalString(report: CanonicalReport): String {
        check(isCanonicalOrderValid()) { "Canonical field order is not ASCII ascending" }
        val values = mapOf(
            "callDateMs" to report.callDateMs.toString(),
            "callToken" to report.callToken,
            "customerId" to (report.customerId?.toString() ?: ""),
            "dataSource" to report.dataSource,
            "deviceId" to report.deviceId,
            "direction" to report.direction,
            "durationSec" to report.durationSec.toString(),
            "offline" to if (report.offline) "true" else "false",
            "phoneHash" to report.phoneHash,
            "salesId" to report.salesId.toString(),
        )
        return CANONICAL_FIELDS.joinToString(FIELD_SEPARATOR) { field -> "$field=${values.getValue(field)}" }
    }

    /** HKDF-SHA256（RFC 5869，L=32 只需 T(1) 一块）。 */
    fun deriveKey(signNonce: String, sessionSalt: String): ByteArray {
        require(signNonce.isNotEmpty()) { "signNonce must be provided by the login session" }
        require(sessionSalt.isNotEmpty()) { "sessionSalt must be provided by the login session" }
        // Extract: PRK = HMAC(key = salt, msg = ikm)
        val prk = hmac(sessionSalt.toByteArray(StandardCharsets.UTF_8), signNonce.toByteArray(StandardCharsets.UTF_8))
        // Expand: T(1) = HMAC(key = PRK, msg = info || 0x01)
        val info = SIGNING_KEY_INFO.toByteArray(StandardCharsets.UTF_8)
        val block = hmac(prk, info + byteArrayOf(0x01))
        return block.copyOf(SIGNING_KEY_LENGTH_BYTES)
    }

    fun computeChecksum(report: CanonicalReport, derivedKey: ByteArray): String =
        hmacHex(derivedKey, buildCanonicalString(report).toByteArray(StandardCharsets.UTF_8))

    /** 去重键：输入均为原始值，不做任何舍入或格式化。 */
    fun buildDedupKey(salesId: Long, phoneHash: String, callDateMs: Long, durationSec: Int): String {
        require(salesId > 0) { "salesId must be a positive integer" }
        require(HEX64.matches(phoneHash)) { "phoneHash must be a 64-char lowercase hex string" }
        require(callDateMs >= 0) { "callDateMs must be a non-negative integer" }
        require(durationSec >= 0) { "durationSec must be a non-negative integer" }
        val material = listOf(
            salesId.toString(),
            phoneHash,
            callDateMs.toString(),
            durationSec.toString(),
        ).joinToString(DEDUP_SEPARATOR)
        return sha256Hex(material)
    }

    fun sha256Hex(text: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(text.toByteArray(StandardCharsets.UTF_8))
            .toHex()

    /**
     * 号码归一化：去首尾空白、去 +86 / 86 前缀、去空格与横线。
     * 仅用于 CallLog 号码与令牌号码的匹配比对；上报只传 hash，不传明文。
     */
    fun normalizePhoneForHash(rawPhone: String): String {
        var normalized = rawPhone.trim()
        if (normalized.startsWith("+86")) {
            normalized = normalized.substring(3)
        } else if (normalized.startsWith("86") && normalized.length > 11) {
            normalized = normalized.substring(2)
        }
        return normalized.replace(Regex("[\\s-]"), "")
    }

    private fun hmac(key: ByteArray, message: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(message)
    }

    private fun hmacHex(key: ByteArray, message: ByteArray): String = hmac(key, message).toHex()

    private fun ByteArray.toHex(): String = joinToString(separator = "") { byte -> "%02x".format(byte) }
}
