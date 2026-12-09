package com.keimai.crm.feature.call

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.keimai.crm.R

/**
 * 拨号期间保活 + 常驻通知。
 *
 * 通话由系统拨号器承载（ACTION_CALL），本服务不持有通话会话，
 * 因此用 specialUse 类型（phoneCall 类型要求 App 自身是通话宿主）。
 */
class CallForegroundService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannel()
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("正在记录通话")
            .setContentText("通话结束后自动上报时长")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            notification,
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
        )
        return START_NOT_STICKY
    }

    private fun ensureChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                "通话记录",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "拨号期间保持 App 存活，确保通话时长可被采集"
                setShowBadge(false)
            },
        )
    }

    private companion object {
        const val CHANNEL_ID = "km_call_recording"
        const val NOTIFICATION_ID = 4101
    }
}
