package com.keimai.crm.core.net

/**
 * 错误码中文映射。
 * 数值与 packages/shared/src/errors/error-codes.ts 的 ERROR_CODE 逐个对齐；
 * 端侧一律按 code 处理，不解析 message 文本。
 */
object ErrorCodes {

    const val OK = 0
    const val UNAUTHORIZED = 40101
    const val FORBIDDEN = 40301
    const val DATA_SCOPE_FORBIDDEN = 40302
    const val NOT_FOUND = 40401
    const val VALIDATION_FAILED = 42201
    const val RATE_LIMITED = 42901
    const val CLAIM_CONFLICT = 40910
    const val CLAIM_COOLDOWN_ACTIVE = 40911
    const val CLAIM_POOL_LIMIT_REACHED = 40912
    const val CALL_TOKEN_INVALID = 40913
    const val THRESHOLD_SNAPSHOT_MISMATCH = 40914
    const val SETTLEMENT_IRREVERSIBLE = 40915
    const val FOLLOW_UP_ALREADY_EXISTS = 40916
    const val UNCLAIMED_ALREADY_HANDLED = 40917
    const val LOW_CONFIDENCE_PENDING_REVIEW = 40920
    const val APP_VERSION_TOO_LOW = 42207
    const val INTERNAL_ERROR = 50001

    private val MESSAGES: Map<Int, String> = mapOf(
        UNAUTHORIZED to "登录已失效，请重新登录",
        FORBIDDEN to "没有操作权限",
        DATA_SCOPE_FORBIDDEN to "该数据不在你的范围内",
        NOT_FOUND to "数据不存在或已被删除",
        VALIDATION_FAILED to "提交的数据不合法",
        RATE_LIMITED to "操作太频繁，请稍后再试",
        CLAIM_CONFLICT to "该客户已被他人抢领",
        CLAIM_COOLDOWN_ACTIVE to "回流冷却中，暂时不能抢领",
        CLAIM_POOL_LIMIT_REACHED to "已到达在库客户上限",
        CALL_TOKEN_INVALID to "通话令牌无效或已过期",
        THRESHOLD_SNAPSHOT_MISMATCH to "阈值快照不一致，请重新拨打",
        SETTLEMENT_IRREVERSIBLE to "该结算已锁定，不可修改",
        FOLLOW_UP_ALREADY_EXISTS to "跟进记录已存在",
        UNCLAIMED_ALREADY_HANDLED to "该未认领记录已处理",
        LOW_CONFIDENCE_PENDING_REVIEW to "置信度偏低，已转人工复核",
        APP_VERSION_TOO_LOW to "APP 版本过低，请升级后再使用",
        INTERNAL_ERROR to "服务器内部错误",
    )

    fun describe(code: Int, fallback: String = ""): String =
        MESSAGES[code] ?: fallback.ifBlank { "操作失败（错误码 $code）" }

    /** 重试也永远不会成功的业务码：队列里应直接丢弃，避免无意义重传。 */
    private val PERMANENT: Set<Int> = setOf(
        CALL_TOKEN_INVALID,
        THRESHOLD_SNAPSHOT_MISMATCH,
        VALIDATION_FAILED,
        APP_VERSION_TOO_LOW,
        FORBIDDEN,
        DATA_SCOPE_FORBIDDEN,
        NOT_FOUND,
    )

    fun isPermanent(code: Int): Boolean = code in PERMANENT
}
