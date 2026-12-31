package com.keimai.crm.core.time

import com.keimai.crm.core.config.AppConfig
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * 时间口径。
 *
 * 归属月与拨号时刻一律按 Asia/Shanghai（固定 +08:00，无夏令时），
 * 与服务端 call-judge.domain.ts::belongMonthOf（callDateMs + 8h 取 UTC 年月）等价。
 */
object TimeUtil {

    private val ZONE: ZoneId = ZoneId.of(AppConfig.timezone)
    private val BELONG_MONTH: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM")
    private val DISPLAY_DATE_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("MM-dd HH:mm")
    private val DISPLAY_DATE: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd")

    fun belongMonth(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZONE).format(BELONG_MONTH)

    /** ISO 8601 +08:00，用于 dialAt / reportedAt（服务端只要求非空串）。 */
    fun isoOffset(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZONE).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

    fun nowIsoOffset(): String = isoOffset(System.currentTimeMillis())

    /** CH-74：拨号键盘历史文案用完整时间「yyyy年MM月dd日 HH:mm:ss」。 */
    fun fullDateTime(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZONE)
            .format(DateTimeFormatter.ofPattern("yyyy年MM月dd日 HH:mm:ss"))

    fun displayDateTime(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZONE).format(DISPLAY_DATE_TIME)

    fun displayDate(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(ZONE).format(DISPLAY_DATE)

    fun today(): LocalDate = Instant.now().atZone(ZONE).toLocalDate()

    fun isToday(epochMs: Long): Boolean =
        Instant.ofEpochMilli(epochMs).atZone(ZONE).toLocalDate() == today()

    /** 解析服务端返回的 ISO 串（可能是 ...Z 或 ...+08:00）；解析失败返回 null。 */
    fun parseIsoToEpochMs(iso: String): Long? = runCatching {
        OffsetDateTime.parse(iso).toInstant().toEpochMilli()
    }.getOrNull()

    fun formatDuration(seconds: Int): String {
        val minutes = seconds / 60
        val rest = seconds % 60
        return if (minutes <= 0) "${rest}秒" else "${minutes}分${rest}秒"
    }
}
