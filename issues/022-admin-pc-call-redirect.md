# 022 · 管理员 PC 仍被拨号事件跳转详情（CH-68）

- **状态**：**CLOSED**（2026-12-31 / CH-68）
- **级别**：高（跨端串号）
- **用户验收口径**：业务员 A 通过 APP 拨号 → **只有登录业务员 A 的 PC 后台**跳转公共池客户详情；其他业务员与管理员 PC 一律不跳。

## 现场取证
- 生产 WS 实测（CH-66 已生效）：业务员 `chen_cy`(4) 的 `call.dialing` 仅投递 `user:4`，`ADMIN(1)` 与 `SALES(5)` 均未收到。
- 但令牌台账显示当天有两台 APP 设备：设备 `d20122733a497bb9` 登录的是 **`admin`(sales_id=1，123 通，最新 16:00:40)**，设备 `bf553e39f47697c6` 才是 `chen_cy`(107 通)。管理员 PC 与 admin 手机属于**同账号**，因此 admin 手机每拨一通、管理员 PC 就跳一次，表现为「业务员在打，管理员一直跳」。

## 修复（双保险）
- `apps/api/src/modules/call/call-token.service.ts`：仅 `user.role !== ROLE.ADMIN` 时发布 `call.dialing`，管理员拨号不产生跳转事件。
- `apps/admin/src/hooks/callDialingBus.ts` / `useCallDialingRedirect.ts`：ADMIN 角色直接返回 false 且不订阅跳转事件；保留 CH-66 的 server `user:<id>` 房间隔离与前端 scope.id 校验。
- 回归单测：API `call-v23.spec.ts` 新增管理员签发不发事件用例；admin `callDialingBus.spec.ts` 新增 ADMIN 角色不跳转用例。

## 验收（生产真实 WS + 真实令牌签发）
同时连接 `ADMIN(1)`、`SALES(4)`、`SALES(5)` 三个 `/km` WebSocket：
1. `SALES(4)` 手动拨号客户 16871 → 仅 `SALES(4)` 收到 `call.dialing`（scope USER:4）；
2. `ADMIN(1)` 拨号客户 16871 → **零客户端收到** `call.dialing`；
`RECEIVED_LIST = ["SALES4_DIAL:sales4"]`，完全符合验收口径。测试令牌已清理。
