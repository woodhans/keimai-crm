package com.keimai.crm.core.net

import kotlinx.serialization.Serializable

/**
 * 统一响应信封（服务端 ResponseInterceptor 包裹）。
 * 业务错误统一 HTTP 200 + body.code != 0；只有鉴权失败才走 HTTP 401。
 */
@Serializable
data class ApiEnvelope<T>(
    val code: Int = 0,
    val message: String = "",
    val data: T? = null,
)

/** 端侧统一结果类型：业务错误码与网络异常分开，避免把 40913 这类语义丢进异常里。 */
sealed interface ApiResult<out T> {

    data class Success<T>(val data: T) : ApiResult<T>

    /** code != 0 的业务错误；message 为服务端英文原文，UI 请用 [ErrorCodes.describe]。 */
    data class BizError(val code: Int, val message: String) : ApiResult<Nothing>

    data class NetworkError(val cause: Throwable) : ApiResult<Nothing>
}

inline fun <T, R> ApiResult<T>.map(transform: (T) -> R): ApiResult<R> = when (this) {
    is ApiResult.Success -> ApiResult.Success(transform(data))
    is ApiResult.BizError -> this
    is ApiResult.NetworkError -> this
}
