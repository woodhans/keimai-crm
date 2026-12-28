package com.keimai.crm.feature.call

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat

/**
 * 通话链路需要的运行时权限。
 *
 * - CALL_PHONE：直接拨号（缺失时降级为 ACTION_DIAL，仍能通话，但不自动采集号码匹配）
 * - READ_CALL_LOG：方案 A 读系统通话时长（缺失时降级为方案 B 自计时）
 * - READ_PHONE_STATE：方案 B 自计时（缺失时只靠方案 A）
 * - POST_NOTIFICATIONS：Android 13+ 前台服务通知
 */
object CallPermissions {

    val REQUIRED: Array<String> = arrayOf(
        Manifest.permission.CALL_PHONE,
        Manifest.permission.READ_CALL_LOG,
        Manifest.permission.READ_PHONE_STATE,
        Manifest.permission.RECORD_AUDIO,
    )

    const val NOTIFICATION: String = Manifest.permission.POST_NOTIFICATIONS

    fun missing(context: Context): List<String> = REQUIRED.filter {
        ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
    }

    fun hasCallLog(context: Context): Boolean = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.READ_CALL_LOG,
    ) == PackageManager.PERMISSION_GRANTED
}
