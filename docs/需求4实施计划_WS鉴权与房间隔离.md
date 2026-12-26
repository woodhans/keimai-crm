# 需求 4 实施计划：WS 鉴权与房间隔离（P0）+ APP 拨号联动 PC（P1）

> 关联：`docs/跨端联动方案评估_需求4与5.md`、`issues/013 WebSocket 连接鉴权缺失`、历史待办 `#71`。
> 基线：CH-49/50/51（线上 `keimai/api:2.8.0`、前端 `index-Cwv3FPff.js`、APP build11）。
> 编制日期：2026-12-26。

---

## 一、目标与范围

| 阶段 | 目标 | 本轮执行 |
|---|---|---|
| **P0** | 补齐 WebSocket 握手鉴权、按角色/用户房间隔离、前端 token 刷新重连，闭环 `issues/013` | **本轮实施并上线** |
| **P1** | 新增 `call.dialing` 事件，APP 拨号时同一销售账号的 PC 后台自动打开客户详情抽屉 | 出计划，P0 验收后执行 |
| **P2** | 需求 5（PC 呼叫 → APP 自动拨号），仅 APP 前台可用；后台唤醒另立项 | 暂不实施（见评估文档） |

---

## 二、现状与缺口（实测事实）

| 项 | 现状 | 缺口 |
|---|---|---|
| `EventsGateway` | `@WebSocketGateway({ namespace: '/km', cors: { origin: '*' } })`，`fanout()` 直接 `this.server?.emit(SOCKET_EVENT_NAME, envelope)` | 无 `OnGatewayConnection`、无鉴权、无房间隔离，任何客户端可收全部信封 |
| 前端 `useWsEvent.ts` | 已传 `auth: { token }`，但后端忽略；token 存在 `localStorage` 与 `useAuthStore` | token 轮换后未主动重连（需求 4） |
| 鉴权复用 | `JwtAuthGuard` 统一校验 `accessSecret / issuer / audience / ALL_ROLES / TOKEN_BLACKLIST` | 需抽出可复用 `verifyAccessToken()`，禁止 WS 另写一套解析 |
| 事件 `scope` | 全库仅 `USER` 与 `GLOBAL` 两类（`DEPT` 已声明但未发布） | 需按 `scope.type` 定向投递，同时不破坏现有 14 个前端刷新事件 |
| Nginx | `/socket.io/` 已配置 Upgrade + 3600s | 无需改动，支持 WSS |

---

## 三、P0 设计规格

### 3.1 握手鉴权（复用同一套 JWT 口径）

1. 在 `JwtAuthGuard` 抽出 `public async verifyAccessToken(token: string): Promise<AuthenticatedUser | null>`：
   - 使用 `loadJwtConfig().accessSecret`、`issuer: 'keimai-crm'`、`audience: 'keimai-clients'`；
   - 校验 `payload.type === 'access'` 且 `ALL_ROLES.includes(payload.role)`；
   - 校验 `await this.blacklist.has(payload.tokenId)`，已登出/已旋转令牌返回 `null`；
   - `canActivate()` 改为调用该方法，HTTP 与 WS 完全共用同一实现。
2. `EventsGateway implements OnGatewayConnection`：
   - 取 token 顺序：`client.handshake.auth.token` → `Authorization: Bearer <token>`；
   - 调用 `verifyAccessToken()`；失败立即 `client.disconnect(true)` 并记录 warn；
   - 成功将 `AuthenticatedUser` 写入 `client.data.user`。

### 3.2 房间映射与事件定向投递

| 角色 | 加入的房间 | 收到的事件 |
|---|---|---|
| `SALES` | `global`、`user:<本人id>`、`dept:<deptId>`（若有） | GLOBAL + 本人 USER + 本部门 DEPT |
| `SUPERVISOR` | `global`、`user:<本人id>`、`user:<下属id...>`、`dept:<deptId>` | GLOBAL + 本人及所辖 USER + 本部门 DEPT |
| `ADMIN` | `global`、`role:ADMIN`、`user:<本人id>`、`dept:<deptId>` | 全量（GLOBAL + 任意 USER/DEPT） |

`fanout(envelope)` 路由：
- `scope.type === 'GLOBAL'` → `server.to('global').emit(...)`
- `scope.type === 'USER'` → `server.to(\`user:${scope.id}\`).to('role:ADMIN').emit(...)`
- `scope.type === 'DEPT'` → `server.to(\`dept:${scope.id}\`).to('role:ADMIN').emit(...)`
- 信封 `scope` 非法或缺失 → 丢弃并 warn（fail-closed，绝不退化成全局广播）。

Supervisor 下属列表在握手时由 `SysUserRepository.find({ where: { supervisorId: user.id }, select: { id: true } })` 一次性查询；同时取本人 `deptId`。用户被调岗/离职后的新连接自动生效，存量连接最长 2h（access token TTL）随重连刷新。

### 3.3 前端配合

- `useWsEvent.ts` 从 `useAuthStore` 订阅 `accessToken` 作为 `useEffect` 依赖；token 变化（登录/刷新/登出）时断开旧 socket 并用新 token 重连。
- 现有 `REFRESH_EVENTS` 白名单与 `km:event` 固定名分发保持不变，14 个业务刷新事件行为回归验证。

### 3.4 单测与验收

| 用例 | 期望 |
|---|---|
| 无 token / 伪造 token / 已黑名单 token 连接 | `disconnect(true)`，不加入任何房间 |
| `verifyAccessToken` 与 `JwtAuthGuard.canActivate` | 同一 secret/issuer/audience/黑名单，登出后两者同时失效 |
| SALES 连接 | 只加入 `user:<self>`，不加入他人房间 |
| SUPERVISOR 连接 | 加入本人 + 所辖下属 `user:<id>` 房间 |
| ADMIN 连接 | 加入 `role:ADMIN`，收全量 USER/DEPT 事件 |
| `fanout` 定向 | USER 事件只投递目标房间 + ADMIN；GLOBAL 只投递 `global`；非法 scope 丢弃 |
| 前端 token 刷新 | 旧 socket 断开，新 socket 携带新 token 建连 |

---

## 四、P1 设计规格（P0 验收后执行）

1. `event-catalog.ts` 新增 `EVENT_NAME.CALL_DIALING = 'call.dialing'` 与 `CallDialingPayload`（`salesId / customerId / sourceSim / issuedAt / manualDial`，**不含明文手机号**），加入 `ALL_EVENT_NAMES`。
2. `CallTokenService` 注入 `EventBusService`，在 `tokens.save()` 成功后且 `customerId !== null` 时发布 `scope: { type: 'USER', id: user.id }`。
3. PC `useWsEvent` / 新增 `useCallDialing` 处理 `call.dialing`：校验 `payload.salesId === 当前用户 id` → `navigate('/customers?open=<customerId>')` → `CustomersPage` 读取 `open` 并调用 `openDetail(id)` 打开 `CustomerDetailDrawer`，随后清除 query；提供「自动跳转开关」默认开启。
4. 验收：销售 A 的 PC 停留在任意页面，A 的 APP 对客户 X 发起呼叫 → PC 自动打开客户 X 详情；销售 B 的 PC 无反应；APP 拨号键盘拨打未命中客户 → 不触发跳转。

---

## 五、部署、兼容与回滚

- **部署顺序**：P0 单测 + 编译 → 替换 3 个 API 容器编译产物 → `docker commit keimai/api:2.9.0` → 更新 `docker-compose.yml` 的 `x-api-common.image` → `docker compose up -d --no-deps api-1 ws-1 scheduler` → `docker exec keimai-nginx-1 nginx -s reload`（刷新上游 IP）→ 上传 admin dist 并 `docker restart keimai-nginx-1`（重新绑定挂载目录）。
- **兼容性**：PC 前端已传 `auth: { token }`，P0 上线后无需先改前端即可握手成功；`useWsEvent` 的 token 重连改动随同次发布，无双版本窗口风险。APP 当前未接 WS，不受影响。
- **回滚**：保留 `docker-compose.yml.preimg-ch52` 与 `apps/admin/dist.bak-ch48` 备份，回滚只需切回 `keimai/api:2.8.0` 并重建 3 个容器 + reload nginx。
- **线上验证清单**：`health=200`；有效 token WSS 握手成功、无效/已登出 token 被拒；A 账号触发 `customer.claimed` 仅 A 的 PC 收到刷新；前端 JS 200 且刷新事件仍正常。

---

## 六、风险与边界

| 风险 | 处置 |
|---|---|
| 原先依赖全局广播的跨用户刷新（如主管需看到下属抢领） | P0 通过 SUPERVISOR 加入下属 `user:<id>` 房间覆盖；ADMIN 通过 `role:ADMIN` 收全量 |
| 长连接持有过期 token | token 过期/吊销发生在连接建立后，现有连接最长存活 2h；P1 可在 `disconnect` 或定时检查中加强，本期不引入周期轮询 |
| `cors: { origin: '*' }` | 鉴权已前移到握手，非授权连接无法订阅；域名收窄列为后续可选加固 |
| P1 自动跳转打断 PC 表单编辑 | 提供自动跳转开关（默认开）与可关闭入口 |
