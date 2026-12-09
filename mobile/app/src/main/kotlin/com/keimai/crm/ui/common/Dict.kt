package com.keimai.crm.ui.common

import androidx.compose.ui.graphics.Color
import com.keimai.crm.ui.theme.DangerRed
import com.keimai.crm.ui.theme.NeutralGrey
import com.keimai.crm.ui.theme.OkGreen
import com.keimai.crm.ui.theme.WarnAmber

/**
 * 服务端枚举 → 中文文案。
 *
 * 取值与 packages/shared/src/enums 逐个对齐（代码为准）；未登记的取值原样透出，避免把
 * 服务端新增状态显示成空白。
 */
object Dict {

    private val CUSTOMER_STATUS = mapOf(
        "PENDING" to "待分配",
        "ASSIGNED" to "已分配",
        "CONFIRMED" to "已确认",
        "VERIFING" to "验证中",
        "PASSED" to "已通过",
        "REJECTED" to "已驳回",
        "TIMEOUT" to "已超时",
        "INVALID" to "已作废",
    )

    private val POOL_STATUS = mapOf(
        "PENDING" to "未分配",
        "POOL" to "公共池",
        "RETURNED" to "已回流",
        "ASSIGNED" to "已分配",
        "MANUAL" to "人工处理",
        "ARCHIVED" to "已归档",
        "FROZEN" to "已冻结",
    )

    private val ROLE = mapOf(
        "ADMIN" to "管理员",
        "SUPERVISOR" to "主管",
        "SALES" to "业务员",
    )

    private val DIRECTION = mapOf(
        "OUTGOING" to "呼出",
        "INCOMING" to "呼入",
        "MISSED" to "未接",
    )

    private val DATA_SOURCE = mapOf(
        "CALLLOG" to "系统通话记录",
        "APP_TIMER" to "APP 自计时",
        "MANUAL" to "人工补录",
    )

    private val CONFIDENCE = mapOf(
        "HIGH" to "高",
        "MEDIUM" to "中",
        "LOW" to "低",
    )

    private val QUEUE_TYPE = mapOf(
        "NORMAL" to "正常",
        "EXCLUDED" to "已排除",
        "EXCEPTION" to "异常",
        "PENDING_CLAIM" to "待认领",
    )

    private val REVIEW_STATUS = mapOf(
        "NONE" to "无需复核",
        "PENDING" to "待复核",
        "PASSED" to "复核通过",
        "REJECTED" to "复核驳回",
    )

    private val SETTLE_STATUS = mapOf(
        "DRAFT" to "草稿",
        "CONFIRMED" to "已确认",
        "PAID" to "已发放",
    )

    /** 轨迹来自 sys_operation_log.action（target=customer）。 */
    private val TRAJECTORY = mapOf(
        "CUSTOMER_IMPORT" to "导入",
        "CUSTOMER_CLAIM" to "抢领",
        "CUSTOMER_ASSIGN" to "分配",
        "CUSTOMER_RECYCLE" to "回收",
        "CUSTOMER_UPDATE" to "资料更新",
        "CUSTOMER_TRANSFER" to "移交",
        "CUSTOMER_READ_PLAIN_PHONE" to "查看明文手机号",
        "CALL_TOKEN_ISSUE_PLAIN_PHONE" to "拨号取号",
        "CLAIM" to "抢领",
        "ASSIGN" to "分配",
        "RECYCLE" to "回收",
        "POOL_RETURN" to "回流公共池",
    )

    fun customerStatus(raw: String): String = CUSTOMER_STATUS[raw] ?: raw

    fun poolStatus(raw: String): String = POOL_STATUS[raw] ?: raw

    fun role(raw: String): String = ROLE[raw] ?: raw

    fun direction(raw: String): String = DIRECTION[raw] ?: raw

    fun dataSource(raw: String): String = DATA_SOURCE[raw] ?: raw

    fun confidence(raw: String): String = CONFIDENCE[raw] ?: raw

    fun queueType(raw: String): String = QUEUE_TYPE[raw] ?: raw

    fun reviewStatus(raw: String): String = REVIEW_STATUS[raw] ?: raw

    fun settleStatus(raw: String): String = SETTLE_STATUS[raw] ?: raw

    fun trajectoryAction(raw: String): String = TRAJECTORY[raw] ?: raw

    /** 状态色：绿=终态/正常，橙=进行中/待处理，红=否决/异常，其余灰。 */
    fun statusColor(raw: String): Color = when (raw) {
        "ASSIGNED", "CONFIRMED", "PASSED", "PAID", "NORMAL", "CLAIMED" -> OkGreen
        "PENDING", "VERIFING", "TIMEOUT", "DRAFT", "PENDING_CLAIM", "POOL", "RETURNED", "MANUAL" -> WarnAmber
        "REJECTED", "INVALID", "EXCEPTION", "EXCLUDED", "FROZEN" -> DangerRed
        else -> NeutralGrey
    }
}
