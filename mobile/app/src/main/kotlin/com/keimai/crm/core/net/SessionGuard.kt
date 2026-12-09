package com.keimai.crm.core.net

/**
 * 40101（access token 失效且刷新失败）时清掉本地会话，UI 会自动退回登录页。
 *
 * 各 ViewModel 拿到业务错误码后调用一次即可，不必各自判断。
 */
fun TokenStore.clearIfUnauthorized(code: Int) {
    if (code == ErrorCodes.UNAUTHORIZED) clearSession()
}
