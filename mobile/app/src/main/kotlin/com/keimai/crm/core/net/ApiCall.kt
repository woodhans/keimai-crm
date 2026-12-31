package com.keimai.crm.core.net

import retrofit2.HttpException

/**
 * 把 Retrofit 调用收敛成 [ApiResult]。
 *
 * - 业务错误：HTTP 200 + body.code != 0 → BizError（UI 按 code 处理）
 * - 鉴权失败：HTTP 401（OkHttp Authenticator 已尝试刷新）→ BizError(40101)
 * - nginx 限流：HTTP 429 → BizError(42901)
 * - 其余（超时、断网、5xx、502）→ NetworkError，交给离线队列重试
 */
/**
 * CH-67：40101 自愈钩子（由 Application 注入 SessionRefresher.refresh）。
 * 令牌旋转竞态 / 过期时先刷新（失败则静默重登），再重试原请求一次，用户无感。
 */
@Volatile
var unauthorizedRecovery: (suspend () -> Boolean)? = null

suspend fun <T : Any> callApi(block: suspend () -> ApiEnvelope<T>): ApiResult<T> =
    callApi(block, allowRecovery = true)

/** CH-69：登录接口禁用 40101 令牌恢复（密码错误不是令牌过期，不能触发刷新/静默重登）。 */
suspend fun <T : Any> callApiNoRecovery(block: suspend () -> ApiEnvelope<T>): ApiResult<T> =
    callApi(block, allowRecovery = false)

private suspend fun <T : Any> callApi(
    block: suspend () -> ApiEnvelope<T>,
    allowRecovery: Boolean,
): ApiResult<T> = try {
    val envelope = block()
    val data = envelope.data
    when {
        envelope.code == ErrorCodes.OK && data != null -> ApiResult.Success(data)
        envelope.code == ErrorCodes.OK -> ApiResult.BizError(ErrorCodes.INTERNAL_ERROR, "empty data")
        envelope.code == ErrorCodes.UNAUTHORIZED && allowRecovery &&
            unauthorizedRecovery?.invoke() == true -> callApi(block, allowRecovery = false)
        else -> ApiResult.BizError(envelope.code, envelope.message)
    }
} catch (error: HttpException) {
    val code = httpStatusToBizCode(error.code())
    if (code == ErrorCodes.UNAUTHORIZED && allowRecovery && unauthorizedRecovery?.invoke() == true) {
        callApi(block, allowRecovery = false)
    } else {
        ApiResult.BizError(code, error.message())
    }
} catch (error: Exception) {
    ApiResult.NetworkError(error)
}

/** data 允许为 null 的接口（例如 /performance/my 尚无结算行）。 */
suspend fun <T : Any> callApiNullable(block: suspend () -> ApiEnvelope<T?>): ApiResult<T?> = try {
    val envelope = block()
    if (envelope.code == ErrorCodes.OK) {
        ApiResult.Success(envelope.data)
    } else {
        ApiResult.BizError(envelope.code, envelope.message)
    }
} catch (error: HttpException) {
    ApiResult.BizError(httpStatusToBizCode(error.code()), error.message())
} catch (error: Exception) {
    ApiResult.NetworkError(error)
}

private fun httpStatusToBizCode(status: Int): Int = when (status) {
    401 -> ErrorCodes.UNAUTHORIZED
    403 -> ErrorCodes.FORBIDDEN
    404 -> ErrorCodes.NOT_FOUND
    429 -> ErrorCodes.RATE_LIMITED
    else -> ErrorCodes.INTERNAL_ERROR
}
