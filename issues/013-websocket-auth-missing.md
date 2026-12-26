# ISSUE-013 WebSocket 连接鉴权缺失

- **级别**：中（安全）
- **状态**：CLOSED（2026-12-26，CH-52；镜像 `keimai/api:2.9.0`）
- **发现时间**：2026-12-15（历史待办登记）
- **位置**：`apps/api/src/modules/**/gateway*`、`apps/admin/src/hooks/useWsEvent.ts`

## 现象

历史待办 #71「补齐 WebSocket 连接鉴权（独立立项）」尚未闭环。当前 WebSocket 事件用于公共池刷新通知，若握手阶段未校验 access token / tokenId，可能出现未授权连接订阅业务事件。

## 需求

1. WebSocket 握手（socket.io `handshake.auth` 或 `Authorization` 头）校验 access token。
2. 复用 JwtAuthGuard 同一套 secret / issuer / audience / 黑名单口径，禁止另写一套解析。
3. 按角色限制房间订阅：SALES 仅本人、SUPERVISOR 所辖、ADMIN 全量。
4. 前端 `useWsEvent` 在 token 刷新后重连并携带新 token。

## 验证方式

1. 无 token 连接被拒。
2. 伪造/已登出 token 连接被拒（黑名单生效）。
3. SALES 只能收到本人相关事件。
4. 刷新登录后事件恢复。

## 闭环记录（CH-52 / 2026-12-26）

1. `JwtAuthGuard` 抽出 `verifyAccessToken()`，HTTP 守卫与 WS 握手共用同一 secret / issuer / audience / 角色白名单 / Redis 黑名单实现。
2. `EventsGateway` 实现 `OnGatewayConnection`：从 `handshake.auth.token` 或 `Authorization: Bearer` 取令牌，校验失败立即 `client.disconnect(true)`；按角色加入 `global`、`user:<id>`、`role:<role>`、`dept:<deptId>`，SUPERVISOR 额外加入全部下属 `user:<id>` 房间。
3. `fanout()` 按 `envelope.scope` 定向投递（GLOBAL → `global`；USER → `user:<id>` + `role:ADMIN`；DEPT → `dept:<id>` + `role:ADMIN`），非法 scope 直接丢弃，绝不退化为全局广播。
4. 前端 `useWsEvent.ts` 订阅 `useAuthStore.accessToken`，登录/刷新/登出后立即断开旧 socket 并用新 token 重连。
5. 验证：API 226 单测（新增 14 例）+ admin 46 单测全过；线上 WSS 实测无 token / 伪造 token / 已登出黑名单 token 均被服务端断开，USER:4 仅命中 sales(4)+主管(11)+ADMIN，GLOBAL 命中全部已鉴权连接，非法 scope 丢弃。实施计划见 `docs/需求4实施计划_WS鉴权与房间隔离.md`。
