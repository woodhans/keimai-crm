package com.keimai.crm.core.net

/**
 * CH-56 长效登录：40101 不再自动清除本地会话、退回登录页。
 *
 * access token 2h 失效由 [SessionRefresher.ensureFresh] 在后台自动旋转续期，
 * refresh token 有效期 365d 且每次刷新轮换；只有用户手动退出登录
 * （AuthRepository.logout）才清除会话。网络异常导致的临时 401 保留登录态，
 * 下一次请求重试即可恢复。
 */
fun TokenStore.clearIfUnauthorized(@Suppress("UNUSED_PARAMETER") code: Int) {
    // 刻意不调用 clearSession()：保持登录态，避免偶发刷新失败误踢用户下线。
}
