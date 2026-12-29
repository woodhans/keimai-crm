package com.keimai.crm.feature.call

import android.Manifest
import android.app.AppOpsManager
import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.provider.CallLog
import androidx.core.content.ContextCompat
import com.keimai.crm.core.crypto.ReportSigner
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/** 系统通话记录里的一行（只取上报需要的字段）。 */
data class CallLogRow(
    val id: Long,
    val number: String?,
    val dateMs: Long,
    val durationSec: Int,
    val type: Int,
    val phoneAccountComponent: String?,
)

/**
 * 方案 A：读系统 CallLog（通话时长权威来源）。
 *
 * 要点（设计文档 §采集方案）：
 * - Android 11+ 必须走 Bundle 参数（QUERY_ARG_SORT_COLUMNS / QUERY_ARG_LIMIT），
 *   不能再往 sortOrder 里塞 "DATE DESC LIMIT n"；
 * - 系统落通话记录有延迟：靠 [observe] 的 ContentObserver 触发 + 指数退避重试，不固定 sleep；
 * - 权限已授但 App Ops 被拒会返回空 cursor —— 用 [canReadByAppOps] 区分「无权限」与「无通话」；
 * - 系统只保留约 500 条，必须及时读取。
 */
@Singleton
class CallLogReader @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    fun hasPermission(): Boolean = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.READ_CALL_LOG,
    ) == PackageManager.PERMISSION_GRANTED

    /** App Ops 二次校验：权限给了但用户/厂商限制仍可能拒读。 */
    fun canReadByAppOps(): Boolean {
        val appOps = context.getSystemService(AppOpsManager::class.java) ?: return false
        val mode = appOps.checkOpNoThrow(
            AppOpsManager.OPSTR_READ_CALL_LOG,
            Process.myUid(),
            context.packageName,
        )
        return mode == AppOpsManager.MODE_ALLOWED
    }

    fun isReadable(): Boolean = hasPermission() && canReadByAppOps()

    /**
     * 读取拨号时刻之后最近的一条呼出记录。
     *
     * @param sinceMs 拨号时刻（epoch 毫秒）；允许 [CLOCK_TOLERANCE_MS] 的时钟偏差。
     * @param phoneTail 号码后四位，用于优先匹配；为空时只按时间取最近一条。
     */
    fun readLatestOutgoing(sinceMs: Long, phoneTail: String?): CallLogRow? {
        if (!isReadable()) return null
        val projection = arrayOf(
            CallLog.Calls._ID,
            CallLog.Calls.NUMBER,
            CallLog.Calls.DATE,
            CallLog.Calls.DURATION,
            CallLog.Calls.TYPE,
            CallLog.Calls.PHONE_ACCOUNT_COMPONENT_NAME,
        )
        val queryArgs = Bundle().apply {
            putStringArray(ContentResolver.QUERY_ARG_SORT_COLUMNS, arrayOf(CallLog.Calls.DATE))
            putInt(
                ContentResolver.QUERY_ARG_SORT_DIRECTION,
                ContentResolver.QUERY_SORT_DIRECTION_DESCENDING,
            )
            putInt(ContentResolver.QUERY_ARG_LIMIT, QUERY_LIMIT)
        }

        var fallback: CallLogRow? = null
        var tailMatch: CallLogRow? = null
        var positiveMatch: CallLogRow? = null
        val cursor = runCatching {
            context.contentResolver.query(CallLog.Calls.CONTENT_URI, projection, queryArgs, null)
        }.getOrNull() ?: return null

        cursor.use { rows ->
            while (rows.moveToNext()) {
                val dateMs = rows.getLong(2)
                if (dateMs < sinceMs - CLOCK_TOLERANCE_MS) continue
                val type = rows.getInt(4)
                if (type != CallLog.Calls.OUTGOING_TYPE) continue
                val row = CallLogRow(
                    id = rows.getLong(0),
                    number = rows.getString(1),
                    dateMs = dateMs,
                    durationSec = rows.getInt(3),
                    type = type,
                    phoneAccountComponent = rows.getString(5),
                )
                if (fallback == null) fallback = row
                if (phoneTail != null && matchesTail(row.number, phoneTail)) {
                    // CH-57：拨号瞬间系统可能先落一条 duration=0 的呼出行，
                    // 真正接通的时长稍后才回填；优先取同号码中时长 > 0 的记录。
                    if (row.durationSec > 0 && positiveMatch == null) positiveMatch = row
                    if (tailMatch == null) tailMatch = row
                }
            }
        }
        return positiveMatch ?: tailMatch ?: fallback
    }

    /** 监听系统通话记录变化；用于在记录落库后立刻触发采集。 */
    fun observe(onChanged: () -> Unit): ContentObserver {
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                onChanged()
            }
        }
        runCatching {
            context.contentResolver.registerContentObserver(CallLog.Calls.CONTENT_URI, true, observer)
        }
        return observer
    }

    fun unregister(observer: ContentObserver) {
        runCatching { context.contentResolver.unregisterContentObserver(observer) }
    }

    private fun matchesTail(number: String?, tail: String): Boolean {
        if (number.isNullOrBlank() || tail.isBlank()) return false
        return ReportSigner.normalizePhoneForHash(number).endsWith(tail)
    }

    private companion object {
        const val QUERY_LIMIT = 30
        /** 系统时间与本机时钟可能存在偏差，留 5 秒容忍。 */
        const val CLOCK_TOLERANCE_MS = 5_000L
    }
}
