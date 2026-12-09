package com.keimai.crm

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

/**
 * 应用入口。
 *
 * WorkManager 通过 [Configuration.Provider] 由 Hilt 接管（清单里已移除默认初始化器），
 * 这样 [com.keimai.crm.data.queue.ReportUploadWorker] 才能注入仓库依赖。
 */
@HiltAndroidApp
class KeiMaiApplication : Application(), Configuration.Provider {

    @Inject
    lateinit var workerFactory: HiltWorkerFactory

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .setMinimumLoggingLevel(android.util.Log.INFO)
            .build()
}
