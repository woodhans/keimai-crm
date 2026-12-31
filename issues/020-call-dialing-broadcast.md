# 020 · APP 拨号导致所有 PC 账号都跳转详情（CH-66）

- **状态**：**CLOSED**（2026-12-31 / CH-66）
- **级别**：高（跨端串号）
- **现象**：业务员 A 从 APP 拨号，其他在线 PC 账号（含 ADMIN）也跳转到该客户公共池详情页。

## 根因
`EventsGateway.fanout()` 对 `USER` scope 一律同时投递 `user:<id>` 与 `role:ADMIN`；前端 `createEnvelopeHandler()` 不做 scope 校验，任何收到 `call.dialing` 的客户端都会投递到跳转总线，存在串号/越权跳转风险。

## 修复
- `apps/api/src/modules/websocket/events.gateway.ts`：`call.dialing` 仅投递 `user:<scope.id>`，不再投递 `role:ADMIN`；其余 USER/DEPT 事件保持 ADMIN 可见不变。
- `apps/admin/src/hooks/useWsEvent.ts`：前端二次校验 `scope.type === 'USER' && scope.id === 当前登录用户 id`，非本人事件不投递跳转总线。
- 回归单测：`events.gateway.spec.ts` 与 `useWsEvent.spec.ts` 各新增隔离用例。

## 验证
API 246 / admin 77（1 skip）单测全绿；部署 `keimai/api:2.16.3` + 前端 `index-DKSbV8f9.js`。
