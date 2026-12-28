package com.keimai.crm.data.queue

import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.CallReportResponse
import com.keimai.crm.core.net.ErrorCodes
import com.keimai.crm.data.local.PendingReportEntity
import com.keimai.crm.data.repo.CallRepository
import com.keimai.crm.feature.followup.FollowUpPromptBus
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** CH-55：前台直传优先，彻底绕开 WorkManager 后台调度被 ROM 限制导致的沟通记录缺失。 */
class ReportUploaderTest {

    private val queue = mockk<ReportQueue>(relaxed = true)
    private val calls = mockk<CallRepository>()
    private val prompts = mockk<FollowUpPromptBus>(relaxed = true)
    private val recordings = mockk<CallRecordingManager>(relaxed = true)
    private val uploader = ReportUploader(queue, calls, prompts, recordings)

    @Test
    fun `上报成功立即出队`() = runBlocking {
        coEvery { queue.all() } returns listOf(row())
        coEvery { calls.report(any()) } returns ApiResult.Success(
            CallReportResponse(7L, false, 30, "NORMAL", "2026-12", false),
        )

        assertTrue(uploader.flush())
        coVerify(exactly = 1) { calls.report(any()) }
        coVerify(exactly = 1) { queue.remove("dedup-1") }
        coVerify(exactly = 0) { queue.scheduleUpload() }
    }

    @Test
    fun `网络失败保留队列并安排后台兜底`() = runBlocking {
        coEvery { queue.all() } returns listOf(row())
        coEvery { calls.report(any()) } returns ApiResult.NetworkError(RuntimeException("offline"))

        assertFalse(uploader.flush())
        coVerify(exactly = 0) { queue.remove(any()) }
        coVerify(exactly = 1) { queue.markAttempt("dedup-1", "offline") }
        uploader.flushAndSchedule()
        coVerify(exactly = 1) { queue.scheduleUpload() }
    }

    @Test
    fun `永久性业务错误直接出队避免死循环`() = runBlocking {
        coEvery { queue.all() } returns listOf(row())
        coEvery { calls.report(any()) } returns ApiResult.BizError(
            ErrorCodes.CALL_TOKEN_INVALID,
            "token expired",
        )

        assertTrue(uploader.flush())
        coVerify(exactly = 1) { queue.remove("dedup-1") }
        coVerify(exactly = 0) { queue.markAttempt(any(), any()) }
    }

    private fun row() = PendingReportEntity(
        dedupKey = "dedup-1",
        callToken = "tok-1",
        salesId = 4L,
        customerId = 12L,
        phoneHash = "a".repeat(64),
        callDateMs = 1_765_000_000_000L,
        durationSec = 45,
        direction = "OUTGOING",
        dataSource = "CALLLOG_ANDROID",
        deviceId = "dev-1",
        offline = false,
        dialAt = "2026-12-26T12:00:00+08:00",
        belongMonth = "2026-12",
        thresholdSnapshotSec = 30,
        thresholdLevel = "NORMAL",
        thresholdIssuedAt = "2026-12-26T11:59:00+08:00",
        confidence = "HIGH",
        reviewStatus = "NONE",
        queueType = "NORMAL",
        reasonCode = null,
        isCountedPerformance = false,
        checksum = "c",
        reportedAt = "2026-12-26T12:01:00+08:00",
        appVersion = "2.1.0",
        clientRequestId = "req-1",
        createdAtMs = 1_765_000_000_000L,
    )
}
