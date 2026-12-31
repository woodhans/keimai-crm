package com.keimai.crm

import android.app.Application
import android.content.Intent
import android.util.Log
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.keimai.crm.core.net.SessionRefresher
import com.keimai.crm.core.net.unauthorizedRecovery
import dagger.hilt.android.HiltAndroidApp
import java.io.PrintWriter
import java.io.StringWriter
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

    @Inject
    lateinit var refresher: SessionRefresher

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .setMinimumLoggingLevel(android.util.Log.INFO)
            .build()

    override fun onCreate() {
        super.onCreate()
        // CH-67：40101 自动刷新/静默重登并重试，登录态永不因令牌过期被动退出。
        unauthorizedRecovery = { refresher.refresh() }
        // CH-32 真机诊断：未捕获异常显示到屏幕供截图反馈，同时写 logcat。
        // 这是兜底诊断，不替代崩溃修复；正常流程不会触发。
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            val sw = StringWriter()
            throwable.printStackTrace(PrintWriter(sw))
            val stack = "Thread: ${thread.name}\n${sw.toString()}"
            Log.e("KeiMaiCrash", stack)
            try {
                val intent = Intent(this, CrashReportActivity::class.java).apply {
                    putExtra(CrashReportActivity.EXTRA_STACK, stack)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
                }
                startActivity(intent)
            } catch (inner: Throwable) {
                Log.e("KeiMaiCrash", "cannot start crash activity: ${inner.message}")
            }
            android.os.Process.killProcess(android.os.Process.myPid())
            kotlin.system.exitProcess(1)
        }
    }
}
