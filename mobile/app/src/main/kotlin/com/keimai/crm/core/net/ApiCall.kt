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
suspend fun <T : Any> callApi(block: suspend () -> ApiEnvelope<T>): ApiResult<T> = try {
    val envelope = block()
    val data = envelope.data
    when {
        envelope.code == ErrorCodes.OK && data != null -> ApiResult.Success(data)
        envelope.code == ErrorCodes.OK -> ApiResult.BizError(ErrorCodes.INTERNAL_ERROR, "empty data")
        else -> ApiResult.BizError(envelope.code, envelope.message)
    }
} catch (error: HttpException) {
    ApiResult.BizError(httpStatusToBizCode(error.code()), error.message())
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
