package com.keimai.crm.core.config

import com.keimai.crm.BuildConfig

/** 端侧常量。取值与 packages/shared 的 APP_CONTRACT / PERFORMANCE_DEFAULTS 保持一致。 */
object AppConfig {

    /** 上报用的 appVersion；服务端最低版本门禁 42207 比对的就是它。 */
    val appVersion: String = BuildConfig.VERSION_NAME

    val minAppVersion: String = BuildConfig.MIN_APP_VERSION

    /** 归属月、拨号时刻一律按该时区计算（服务端 belongMonthOf 同口径）。 */
    val timezone: String = BuildConfig.TIMEZONE

    /** 默认服务器地址（不含 /api/v1 前缀；登录页可在「服务器地址」里改）。 */
    val defaultBaseUrl: String = BuildConfig.API_BASE_URL

    /** API 前缀，Retrofit baseUrl 与手工刷新请求共用。 */
    const val API_PREFIX: String = "/api/v1"
}
