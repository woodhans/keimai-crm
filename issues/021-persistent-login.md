# 021 · APP / PC 登录后令牌仍失效、PC 缺记住账号密码（CH-67）

- **状态**：**CLOSED**（2026-12-31 / CH-67）
- **级别**：高（登录态）
- **现象**：APP 部分用户登录后仍出现「登录已失效」；PC 端到期直接跳登录页且需要重新输入账号密码。

## 根因
- APP：`JWT_REFRESH_TTL=365d` 但 refresh 旋转（旧 tokenId 立即拉黑）在并发/网络抖动下可能失败，40101 直接呈现给 UI，缺少自愈与静默重登；`callApi` 没有 40101 恢复重试。
- PC：`api/client.ts` 遇到 401/40101 直接 `logout()` + 跳登录页，完全没有 `/auth/refresh` 流程；登录页无「记住账号密码」。

## 修复
- APP：`SessionRefresher` 注入 `Provider<ApiService>` 打破 DI 环，refresh 失败时用加密记住的账号密码静默重登；`ApiCall.kt` 新增 `unauthorizedRecovery` 钩子，40101 自动刷新/重登并重试原请求一次；`KeiMaiApplication` 注册钩子；`ksp.incremental=false` 规避 KSP 增量对 Provider 构造参数的内部错误。
- PC：`api/client.ts` 响应拦截器 401/40101 先调 `/auth/refresh`（绕开拦截器递归、并发共用一次刷新）并重试原请求；`startTokenKeepAlive()` 每 5 分钟 + 窗口聚焦主动续期；`stores/auth.ts` 新增记住账号密码存储；`LoginPage` 新增勾选（默认开启）并预填，手动登出只清 token 保留凭据。
- 回归单测：`stores/auth.spec.ts`、`api/client.spec.ts` 各新增用例。

## 验证
typecheck 4/4、API 246 / admin 77（1 skip）/ shared 28 / Android 28 单测全绿；部署 `keimai/api:2.16.3` + 前端 `index-DKSbV8f9.js` + APP build17（`deliverables/km-crm-v2.1.0-build17-persistent-login.apk`），默认地址守卫 PASS，HEALTH=200。
