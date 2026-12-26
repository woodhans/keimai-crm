package com.keimai.crm.data.queue

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject

/**
 * 补传队列后台执行器（CH-55 起委托给 [ReportUploader]，与前台直传共用同一套幂等逻辑）。
 *
 * 重试次数用尽后返回 failure：记录仍留在 Room，下次 App 启动、回到前台或新通话入队时会再次触发。
 */
@HiltWorker
class ReportUploadWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted params: WorkerParameters,
    private val uploader: ReportUploader,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = when {
        uploader.flush() -> Result.success()
        runAttemptCount >= MAX_ATTEMPTS -> Result.failure()
        else -> Result.retry()
    }

    private companion object {
        const val MAX_ATTEMPTS = 8
    }
}
