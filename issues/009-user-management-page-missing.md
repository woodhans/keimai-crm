# 009 · 后台缺少业务员 / 业务主管管理页面（新增账号只能改库）

| 项 | 内容 |
|---|---|
| ID | **009** |
| 类型 | **功能缺口 / 待开发需求**（非缺陷） |
| 级别 | 中（运营阻塞：每新增一个业务员都要人工改库） |
| 状态 | **已解决（2026-12-10，KM-PRD-2026-005 / CH-26）** |
| 提出人 | 主理人（伍柏川） |
| 日期 | 2026-12-10 |
| 触发场景 | V2.1 部署后需要新增两个业务员（陈彩云 / 罗伟民），管理员后台**找不到任何「添加业务员 / 添加业务主管」入口**，只能登录后用 SQL 直接插入 `sys_user` 表。 |

## 1. 现状（实读代码确认，非推断）

| 层 | 现状 | 位置 |
|---|---|---|
| 后端接口 | 已有 `GET /users`（列表）、`PUT /users/:id`（编辑）、`POST /users/:id/disable`（停用） | `apps/api/src/modules/user/user.controller.ts:11-29` |
| 后端缺口 | **无创建账号接口**（无 `POST /users`），无法在后台新增业务员/主管 | 同上 |
| 前端页面 | **完全没有**用户/业务员/主管管理页面 | `apps/admin/src/pages/` 无 user/staff/employee 相关目录 |
| 前端路由 | `router/meta.ts` 无用户管理菜单项 | `apps/admin/src/router/meta.ts` |
| 唯一入口 | 直接写库：`INSERT INTO sys_user(name,account,pwd_hash,role,status,...)`，密码需手工 argon2id 哈希 | 本次部署实操 |

## 2. 需求（最小可用口径）—— 已实现，见 KM-PRD-2026-005 / CH-26

### 2.1 后端（补创建 + 复用既有）
- 新增 `POST /users` 创建账号：`{ name, account, password, role, supervisorId? }`
  - `account` 唯一性校验（重复返回既有错误码）
  - 密码服务端 argon2id 哈希（复用 `auth.service.ts` 同一实现，**禁止明文入库**）
  - `role` 仅允许 `SUPERVISOR` / `SALES`（**不允许后台创建 ADMIN**，避免权限膨胀）
  - `@RequireRoles(ADMIN)` —— 仅管理员可创建
- 既有 `GET /users` / `PUT /users/:id` / `POST /users/:id/disable` 保持不变

### 2.2 前端（新建页面）
- 新增 `apps/admin/src/pages/users/index.tsx`：用户列表 + 新增表单 + 编辑 + 停用/启用
- `router/meta.ts` 追加 `{ path: '/users', title: '用户管理', requiredRole: ROLE.ADMIN }`（仅管理员可见）
- `router/index.tsx` 注册路由
- 表单字段：姓名 / 账号 / 初始密码 / 角色（主管/业务员）/ 所属主管（可选，`supervisor_id`）
- 手机号作为账号时，注意 `role=SALES` 的 `supervisor_id` 归属正确设置（影响 DataScope `SUPERVISED`）

### 2.3 权限与审计
- 新增/编辑/停用均写 `sys_operation_log`（复用既有审计机制）
- 列表手机号按既有脱敏口径展示（若 `account` 为手机号）

## 3. 验收标准
1. ADMIN 登录后菜单出现「用户管理」，可打开
2. 能新增一个 SALES 账号，用初始密码能登录，role=SALES 正确
3. 能新增一个 SUPERVISOR 账号，`supervisor_id` 可指派
4. 无法创建 ADMIN 账号（后端拒绝）
5. SUPERVISOR / SALES 登录看不到「用户管理」菜单，直接访问接口返回 403
6. 停用账号后该账号无法登录

## 4. 临时替代方案（在页面开发完成前）
新增账号仍按本次部署方式：本地生成 argon2id 哈希 → SQL 插入。参考本次 `seed_users_v21.sql`（哈希用 `apps/api/node_modules/argon2` 生成，参数为默认 argon2id）。
