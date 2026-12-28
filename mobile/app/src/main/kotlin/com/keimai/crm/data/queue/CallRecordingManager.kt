package com.keimai.crm.data.queue

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.media.MediaRecorder
import android.util.Log
import androidx.core.content.ContextCompat
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.data.repo.CallRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

/**
 * CH-56：通话录音采集与上传。
 *
 * Android 10+ 对普通三方应用不开放 VOICE_CALL（需 CAPTURE_AUDIO_OUTPUT 系统签名权限），
 * 因此优先尝试 VOICE_CALL（部分定制 ROM 可用），失败自动降级为 MIC + 免提；
 * 建议通话时开启免提以保证双端声音都能录入。录音文件先落应用私有目录，
 * 通话上报成功拿到 callSessionId 后以原始二进制上传，最终入库到 call_recording。
 */
@Singleton
class CallRecordingManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val calls: CallRepository,
) {

    data class PendingRecording(
        val file: File,
        val mime: String,
        val durationSec: Int,
        var attempts: Int = 0,
    )

    private val mutex = Mutex()
    private var recorder: MediaRecorder? = null
    private var activeToken: String? = null
    private var startedAtMs: Long = 0L
    private val pending = mutableMapOf<String, PendingRecording>()
    private val sessionIds = mutableMapOf<String, Long>()

    /** 通话接通（OFFHOOK）时启动录音；无权限或设备不支持则静默降级，不影响拨打主链路。 */
    suspend fun start(callToken: String): Boolean = mutex.withLock {
        if (recorder != null || activeToken != null) return@withLock false
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return@withLock false
        }
        val dir = File(context.filesDir, "recordings").apply { mkdirs() }
        val file = File(dir, "$callToken.m4a")
        val audioManager = context.getSystemService(AudioManager::class.java)
        runCatching {
            audioManager?.mode = AudioManager.MODE_IN_CALL
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = true
        }
        val created = createRecorder(file)
        if (created == null) {
            Log.w(TAG, "MediaRecorder init failed for $callToken")
            return@withLock false
        }
        recorder = created
        activeToken = callToken
        startedAtMs = System.currentTimeMillis()
        true
    }

    /** 通话结束（IDLE / 采集收敛）时停止录音并登记待上传文件。 */
    suspend fun stop(callToken: String): PendingRecording? = mutex.withLock {
        if (activeToken != callToken && activeToken != null) return@withLock null
        val active = recorder
        recorder = null
        activeToken = null
        if (active == null) return@withLock null
        val durationSec = ((System.currentTimeMillis() - startedAtMs) / 1000L).toInt()
        runCatching {
            active.stop()
        }.onFailure { Log.w(TAG, "MediaRecorder stop failed: ${it.message}") }
        runCatching { active.release() }
        val file = File(File(context.filesDir, "recordings"), "$callToken.m4a")
        if (!file.exists() || file.length() == 0L) return@withLock null
        val item = PendingRecording(file, "audio/mp4", durationSec)
        pending[callToken] = item
        item
    }

    /** 通话上报成功拿到 callSessionId 后上传对应录音。 */
    suspend fun uploadIfPresent(callToken: String, callSessionId: Long): Boolean {
        sessionIds[callToken] = callSessionId
        return uploadOne(callToken)
    }

    /** 回到前台 / 冷启动时补传曾因网络失败滞留的录音。 */
    suspend fun flushPending(): Boolean {
        var allSent = true
        for (token in sessionIds.keys.toList()) {
            if (!uploadOne(token)) allSent = false
        }
        return allSent
    }

    private suspend fun uploadOne(callToken: String): Boolean = mutex.withLock {
        val sessionId = sessionIds[callToken] ?: return@withLock true
        val item = pending[callToken] ?: return@withLock true
        if (item.attempts >= MAX_ATTEMPTS) {
            pending.remove(callToken)
            sessionIds.remove(callToken)
            item.file.delete()
            return@withLock true
        }
        item.attempts += 1
        when (val result = calls.uploadRecording(sessionId, item.file, item.mime, item.durationSec)) {
            is ApiResult.Success -> {
                pending.remove(callToken)
                sessionIds.remove(callToken)
                item.file.delete()
                true
            }
            is ApiResult.BizError -> {
                if (com.keimai.crm.core.net.ErrorCodes.isPermanent(result.code)) {
                    pending.remove(callToken)
                    sessionIds.remove(callToken)
                    item.file.delete()
                    true
                } else {
                    false
                }
            }
            is ApiResult.NetworkError -> false
        }
    }

    private fun createRecorder(file: File): MediaRecorder? {
        for (source in intArrayOf(MediaRecorder.AudioSource.VOICE_CALL, MediaRecorder.AudioSource.MIC)) {
            val candidate = MediaRecorder()
            try {
                candidate.setAudioSource(source)
                candidate.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                candidate.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                candidate.setAudioEncodingBitRate(64_000)
                candidate.setAudioSamplingRate(16_000)
                candidate.setOutputFile(file.absolutePath)
                candidate.prepare()
                candidate.start()
                return candidate
            } catch (error: Throwable) {
                Log.w(TAG, "audio source $source unavailable: ${error.javaClass.simpleName}")
                runCatching { candidate.release() }
            }
        }
        return null
    }

    private companion object {
        const val TAG = "CallRecordingManager"
        const val MAX_ATTEMPTS = 8
    }
}
