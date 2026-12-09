package com.keimai.crm.feature.call

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.telephony.PhoneStateListener
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.content.ContextCompat
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 方案 B：App 自计时（交叉校验用）。
 *
 * 计时起点是 OFFHOOK（客户接听），不含振铃；终点是回到 IDLE。
 * 需要 READ_PHONE_STATE；无权限时静默降级，只用方案 A。
 */
@Singleton
class CallStateWatcher @Inject constructor(
    @ApplicationContext private val context: Context,
) {

    private var listener: PhoneStateListener? = null

    fun hasPermission(): Boolean = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.READ_PHONE_STATE,
    ) == PackageManager.PERMISSION_GRANTED

    /** @param onState 回调 TelephonyManager.CALL_STATE_*（RINGING / OFFHOOK / IDLE）。 */
    fun start(onState: (Int) -> Unit): Boolean {
        if (!hasPermission()) return false
        val telephony = context.getSystemService(TelephonyManager::class.java) ?: return false
        val watcher = object : PhoneStateListener() {
            @Deprecated("Deprecated in API 31, kept for minSdk 26 compatibility")
            override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                onState(state)
            }
        }
        return try {
            telephony.listen(watcher, PhoneStateListener.LISTEN_CALL_STATE)
            listener = watcher
            true
        } catch (error: SecurityException) {
            Log.w(TAG, "listen call state denied: ${error.message}")
            listener = null
            false
        }
    }

    fun stop() {
        val watcher = listener ?: return
        val telephony = context.getSystemService(TelephonyManager::class.java)
        runCatching { telephony?.listen(watcher, PhoneStateListener.LISTEN_NONE) }
        listener = null
    }

    private companion object {
        const val TAG = "CallStateWatcher"
    }
}
