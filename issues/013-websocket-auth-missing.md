# ISSUE-013 WebSocket 连接鉴权缺失

- **级别**：中（安全）
- **状态**：OPEN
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
