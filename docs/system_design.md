# 操作指南页面 · 系统设计（阶段一勘察 + 阶段二 PRD 口径合并）

> **文档状态**：已合并产品经理增量 PRD（**KM-PRD-2026-003 / CH-14《操作指南（帮助页）增量产品需求 V2.0》**）的已定口径。
> 本文件由架构师 `software-architect` 产出，**不含任何代码实现**。
>
> - 勘察基线：`F:\works\CRM` 本地工作区（`apps/admin` + `packages/shared` + `apps/api`）
> - 勘察范围：`apps/admin/src`（router / components / stores / pages / api / App / main）、`packages/shared/src`、`apps/api/src/common`、`apps/api/src/modules`、`deploy/nginx`
> - 所有事实性结论均标注 `文件:行号`；推导结论显式标注「推断」；**产品已裁决项标注「PRD 定稿」并视为不可再议**
>
> **阶段划分说明**：本文件第 1~2 章为阶段一代码勘察（事实层，不随 PRD 变化）；第 3 章起为合并 PRD 后的设计定稿层。
>
> **★ 时效性说明（2026-12-09，KM-PRD-2026-004 / V2.1）**：第 1~2 章中「客户资料页（`/customers`）」相关的字段、列、页签、按钮描述**已被 V2.1 改造取代**，其中直接描述产品行为的表格行已**原位修订**（客户资料按钮、客户详情 Descriptions、客户详情 Tab、Alert 用法证据）；其余 `文件:行号` 证据因该页改造发生**行号漂移**——**行号仅作证据、不承载口径**。冲突一律以代码与 `docs/产品需求_增量V2.1.md` 为准。

---

## 0.0 阶段三新增产出（2026-12-08 追加）

| # | 产出 | 位置 | 状态 |
|:-:|---|---|:-:|
| 1 | **`tests/verify_guide_content.py`** —— C1~C8 静态校验脚本（Python 标准库 + Node 22 实跑 TS 求值），11 组合成夹具自测全绿 | `tests/verify_guide_content.py` | ✅ **已交付** |
| 2 | **R3 水平菜单溢出实测方案**（判定方法 / 脚本骨架 / 触发条件 / 顶栏按钮备选改法） | §12.3.9b | ✅ **已出方案**（待 engineer-3 回传后执行） |
| 3 | **内容源 `content/*.ts`（6 文件）** —— 14 章 / 26 小节 / 80 步骤 / 54 注意事项，**与 PRD 附录 E 逐字差异 0** | `apps/admin/src/pages/guide/content/` | ✅ **已交付**（§12.3.10b） |
| 4 | **两处 PRD 内部冲突的裁决**（C4 章节级/块级拆分、E5 否定语境） | §12.5b | ⚠️ **待 PM 复核** |

> **分工说明**：本阶段起架构师**不写** `index.tsx` / `types.ts` / `model.ts` 与 `router/` 两处（属 engineer-3 的 #70 范围），**只产出 `content/` 6 文件 + 校验脚本 + 方案设计** ⇒ 无并发写冲突。
> **engineer-3 待办**：按 §12.3.10b 的 `types.ts` 契约实现类型定义（内容源只 `import type`，缺 `types.ts` 时 tsc 会报错）。

---

## 0. 结论摘要

**阶段二（2026-12-08）本文件含三块定稿产出**：

| # | 产出 | 位置 | 性质 |
|:-:|---|---|---|
| 1 | **#67 P0 会话恢复修复**最终设计 | §12.1 | 修既有缺陷（批 1） |
| 2 | **#68 WebSocket 路径修复**最终设计 | §12.2 | 修既有缺陷（批 2） |
| 3 | **指南页**最终设计 | §12.3 | 新增功能（批 3） |

**三块严格分离**：文件不重叠、验收独立、分三个 PR / 三个发版批次。

### 0.1 指南页定稿摘要

「操作指南页」是**纯前端静态内容页**：

| 维度 | 定稿结论 |
|---|---|
| 实现形态 | 纯前端静态渲染，**零网络请求、零轮询**（PRD 定稿） |
| 后端改动 | **零**。`apps/api` 保持零 diff（PRD 定稿 + 验收第 49 条） |
| 路由 | `/guide`，`ROUTE_META` 末尾追加 1 条，**不设 `requiredRole`** ⇒ 登录即可进，三角色恒可见，**F5 后仍可达**（PRD V2.1 R1） |
| 菜单位置 | `ROUTE_META` 数组**末尾** ⇒ 顶部菜单**最末位**（验收第 39 条） |
| 角色过滤 | **显式角色枚举**（`roles: Role[]`），章节级 + 块级两级；**禁用** `ROLE_PERMISSION_SUPERSET` 推导（PRD 定稿） |
| 两套语义 | 内容归属=**精确匹配** `roles.includes()`；页面准入=**超集语义** `roleAllows()` —— **分函数隔离**（PRD R3） |
| 越权链接 | 按**目标页自身** `requiredRole` 过滤 ⇒ **整条不渲染**（不是 disabled、不是打回 `/`） |
| 页面形态 | 单页；**左侧锚点目录（`Anchor`）+ 右侧折叠卡片（`Collapse`）**；首章默认展开；不用分页签、不做多页（PRD 定稿） |
| 章节规模 | 14 章 `g0`~`g13`；可见数 **ADMIN 14 / SUPERVISOR 13 / SALES 10**（严格嵌套成立，解唯一） |
| 变更量 | **新增 10 个文件 + 修改 2 个既有文件**（详见 §12.3.5） |
| 静态校验 | `tests/verify_guide_content.py`，C1~C8（QA 承接），判定逻辑要点见 §12.3.8 |

### 0.2 两个 P0 缺陷的定稿结论

| # | 缺陷 | 定稿方案 | 改动面 | 后端 |
|:-:|---|---|---|:-:|
| **#67** | F5 刷新后 `role===null` ⇒ 菜单清空 + 内容区白屏 | **Q-A = 方案甲**：模块级**同步**解 JWT 载荷恢复 role（`stores/auth.ts` **1 个文件**，零竞态、零 loading 态、12 页零改动）<br>**Q-B = B3**：refresh 路径本轮不做，拆独立任务<br>**Q-C = 不做** role 持久化 | **1 文件** | **零** |
| **#68** | WS 握手失败 ⇒ 生产实时推送完全失效 | **3 处 nginx**（宿主机 + `nginx.single.conf` + `nginx.conf` 多实例形态）+ **1 处客户端**（URL 追加命名空间 `/km`）<br>⚠️ **实测发现命名空间是第二个独立缺陷**：只修 nginx 会得到「握手 101 成功但零事件到达」——**这是比握手失败更隐蔽的故障** | **3 文件 + 1 处服务器配置** | **零** |

> **实测证据**：命名空间缺陷已用**真实的 `@nestjs/platform-socket.io` IoAdapter** 复刻 NestJS 注入链复现（§12.2.1）——`@WebSocketServer()` 注入的是 `/km` 的 **Namespace 对象**（非根 Server），事件只广播给 `/km` 客户端。
> **`/ws/` 无任何消费者**：全仓代码零命中 ⇒ 可直接改名，无需保留旧段（§12.2.2）。

---

## 1. 现有前端架构事实清单（阶段一勘察，事实层）

### 1.1 技术栈与 UI 组件库（**重要纠偏：不是 MUI，是 Ant Design 5**）

| 项 | 实际取值 | 出处 |
|---|---|---|
| 组件库 | **Ant Design 5**（声明 `antd@^5.19.0`，实测安装 `5.29.3`）。**全仓无 MUI / @mui/material** | `apps/admin/package.json:14`；`apps/admin/node_modules/antd/package.json` |
| 图表 | `recharts@^2.12.0` | `apps/admin/package.json:24` |
| 长列表 | `react-window@^1.8.10` | `apps/admin/package.json:22` |
| CSS | Tailwind `^3.4.7`，**`preflight: false`**（仅保留 utilities，避免污染 antd 样式）+ 少量 `style` 内联 | `apps/admin/tailwind.config.js:9-11`；`apps/admin/src/index.css:1-3` |
| 主题 | antd `ConfigProvider`：`colorPrimary='#1E3D2B'`、`borderRadius=9`；品牌色 `brand.DEFAULT=#1E3D2B` / `soft=#E7EDE2` / `amber=#C08A2D` | `apps/admin/src/main.tsx:29-36`；`apps/admin/tailwind.config.js:13-15` |
| 数据获取 | `@tanstack/react-query@^5.51.0`（`refetchOnWindowFocus:false`, `retry:1`） | `apps/admin/src/main.tsx:13-20` |
| 状态 | `zustand@^4.5.0`（**仅登录态用 store**，其余页面用 `useState`） | `apps/admin/src/stores/auth.ts:6` |
| 路由 | `react-router-dom`（声明 `^6.24.0`，实测 `6.30.6`），`createBrowserRouter` | `apps/admin/package.json:20`；`apps/admin/src/router/index.tsx:28` |
| HTTP | `axios@^1.7.0` + 自建信封解包 | `apps/admin/src/api/client.ts:35-115` |
| 实时 | `socket.io-client@^4.7.0`，**零周期轮询**，仅 WS 事件驱动刷新 | `apps/admin/src/hooks/useWsEvent.ts:1-4, 44-52` |
| 其他 | `dayjs`（绩效规则页）、`xlsx`（客户导入）、`zod`（shared DTO） | `apps/admin/package.json:16,23,25` |

> **指南页可用但项目尚未使用的 antd 组件**：`Collapse`、`Anchor`、`Timeline`、`Steps`、`Segmented` 均已在 `apps/admin/node_modules/antd/es/` 中存在 ⇒ **零新增依赖**即可实现「左侧锚点目录 + 右侧折叠卡片」（PRD 定的页面形态）。

### 1.2 路由组织方式

| 事实 | 出处 |
|---|---|
| 单一 `createBrowserRouter` 路由表，集中在 `src/router/index.tsx` | `apps/admin/src/router/index.tsx:28-61` |
| **无懒加载**：13 个页面全部静态 `import`，无 `React.lazy` / `Suspense` | `apps/admin/src/router/index.tsx:8-20` |
| 路由结构：`/login` 公开 → 其余全部包在 `<AuthGuard><AppShell/></AuthGuard>` 下，`AppShell` 内用 `<Outlet/>` 承载子路由 | `apps/admin/src/router/index.tsx:29-60`；`apps/admin/src/components/AppShell.tsx:57-59` |
| 兜底路由 `{ path: '*' }` → `<Navigate to="/" replace />` | `apps/admin/src/router/index.tsx:58` |
| **路由门槛单一来源 = `ROUTE_META`**，`guarded(path, node)` 按 `path` 反查 meta 取 `requiredRole` | `apps/admin/src/router/index.tsx:23-26`；`apps/admin/src/router/meta.ts:14-34` |
| `ROUTE_META` 共 **12 条**，字段 `{ path, title, requiredRole? }`，**`path` 为绝对路径**（`/customers`、`/performance/rules`）；而路由 children 用相对路径（`customers`），二者靠 `guarded()` 显式传绝对路径对齐 | `apps/admin/src/router/meta.ts:8-34`；`apps/admin/src/router/index.tsx:37-57` |
| `findRouteMeta(path)` 已导出但**全仓无人调用**（可直接复用做「关联页面链接」校验） | `apps/admin/src/router/meta.ts:36-38`（Grep 全仓仅定义处命中） |
| SPA 刷新回落：nginx `try_files $uri $uri/ /index.html` ⇒ 直接访问/刷新 `/guide` 正常回落 | `deploy/nginx/nginx.single.conf:66`；`deploy/nginx/nginx.conf:73` |

### 1.3 路由守卫（两级）

| 事实 | 出处 |
|---|---|
| 外层 `<AuthGuard>`（**不带** `requiredRole`）仅校验 `accessToken` 非空 → 否则跳 `/login` 并带 `state.from` | `apps/admin/src/router/index.tsx:30-35`；`apps/admin/src/router/AuthGuard.tsx:21-23` |
| 内层 `guarded(path, node)` 按 `ROUTE_META.requiredRole` 判角色 → 不满足则 `<Navigate to="/" replace />` | `apps/admin/src/router/index.tsx:23-26`；`apps/admin/src/router/AuthGuard.tsx:24-26` |
| 判定函数统一用 shared 的 `roleAllows(actor, required)`（超集语义），**明确禁止字符串序比较** | `apps/admin/src/router/AuthGuard.tsx:3,8,24`；`packages/shared/src/enums/role.enum.ts:32-34` |
| `roleAllows` 语义 = `ROLE_PERMISSION_SUPERSET[actor].includes(required)`，即 **ADMIN ⊃ SUPERVISOR ⊃ SALES** | `packages/shared/src/enums/role.enum.ts:19-23, 32-34` |
| ⇒ `requiredRole: ROLE.SALES` 表示「SALES 及以上」= **三种角色全部通过**（`ROLE_PERMISSION_SUPERSET[ADMIN]` 含 SALES、`[SUPERVISOR]` 含 SALES、`[SALES]` 含 SALES） | `packages/shared/src/enums/role.enum.ts:19-23` |
| **登录回跳既有逻辑**：`AuthGuard` 传 `state={{ from: location.pathname }}` → `LoginPage` 读 `location.state.from` 并 `navigate(from)` ⇒ 未登录访问 `/guide` 会跳 `/login`，登录后自动回到 `/guide` | `apps/admin/src/router/AuthGuard.tsx:22`；`apps/admin/src/pages/login/index.tsx:33-35` |

### 1.4 菜单渲染与「按角色过滤」既有机制（**PRD 已确认可复用**）

> **PRD/PM 提问核实结论（实读确认）**：「菜单项到底是不是直接由 `ROUTE_META` 数组顺序生成？追加一条 `requiredRole: ROLE.SALES` 的 `/guide` 是否就能自动出现在菜单末位？追加位置对既有菜单项顺序有无影响？」
> **答**：**是，全部确认。** 证据如下。

| 核实项 | 结论与证据 |
|---|---|
| 菜单是否由 `ROUTE_META` 单一来源生成 | ✅ 是。`AppShell.tsx:21-24` 直接 `ROUTE_META.filter(...).map(...)` 生成 `menuItems`，**无独立菜单配置文件** |
| 追加一条 meta 是否自动出现在菜单 | ✅ 是。`filter` + `map` 无任何白名单/黑名单，meta 条目自动变菜单项，`key = item.path`、`label = item.title` |
| 是否出现在**末位** | ✅ 是。`Array.prototype.map` **保序**，菜单顺序 = `ROUTE_META` 数组顺序 ⇒ 追加到数组末尾即菜单最右 |
| 追加是否影响既有菜单项顺序 | ❌ **不影响**。数组末尾追加是纯增量操作，既有 12 项的相对顺序与绝对下标完全不变 |
| `requiredRole: ROLE.SALES` 是否三角色都可见 | ✅ 是。过滤条件 `(role !== null && roleAllows(role, item.requiredRole))`；三角色的 `ROLE_PERMISSION_SUPERSET` 均含 `SALES`（`role.enum.ts:19-23`） |
| 现有 filter 的实际表达式 | `item.requiredRole === undefined \|\| (role !== null && roleAllows(role, item.requiredRole))` —— `AppShell.tsx:22-23` |

| 其他菜单事实 | 出处 |
|---|---|
| 菜单渲染：antd `<Menu mode="horizontal" theme="dark">`，`onClick` → `navigate(key)` | `apps/admin/src/components/AppShell.tsx:49-56` |
| `selectedKeys={[location.pathname]}`（**精确路径匹配**） | `apps/admin/src/components/AppShell.tsx:53` |
| 顶栏已展示角色与数据范围：`<Tag color="blue">{role}</Tag>`、`<Tag color="gold">{ROLE_DATA_SCOPE[role]}</Tag>`、账号、登出 | `apps/admin/src/components/AppShell.tsx:34-47` |
| **页面内按钮级角色过滤**既有写法：`const role = useAuthStore((s) => s.role); const canX = role !== null && roleAllows(role, ROLE.ADMIN);` | `pages/customers/index.tsx:56,80-81`；`pages/tasks/index.tsx:38-39`；`pages/templates/index.tsx:61-62`；`pages/performance/rules/index.tsx:45-46`；`pages/tags/index.tsx:52` |

### 1.5 登录态读取方式（**PRD 已确认可复用**）

> **PRD/PM 提问核实结论**：「`stores/auth.ts` 里当前用户 `role` 的读取方式（hook 名 / store selector），以及 `roleAllows` / `ROLE_PERMISSION_SUPERSET` 的确切导入路径与签名。」
> **答**：见下表，**全部确认**。

| 核实项 | 结论与证据 |
|---|---|
| store hook 名 | ✅ `useAuthStore`（zustand `create`），定义于 `apps/admin/src/stores/auth.ts:74` |
| `role` 字段读取方式 | ✅ `const role = useAuthStore((state) => state.role);` —— **selector 单字段订阅**，`state.role` 类型 `Role \| null`（`stores/auth.ts:33`） |
| `roleAllows` 导入路径 | ✅ `import { roleAllows, type Role } from '@keimai/shared';`（浏览器经 vite alias 解析到 `packages/shared/src/index.browser.ts` → `enums/role.enum.ts`）—— 见 `apps/admin/src/router/AuthGuard.tsx:8`、`components/AppShell.tsx:6` |
| `roleAllows` 签名 | ✅ `roleAllows(actor: Role, required: Role): boolean`，实现 `ROLE_PERMISSION_SUPERSET[actor].includes(required)` —— `packages/shared/src/enums/role.enum.ts:32-34` |
| `ROLE_PERMISSION_SUPERSET` 签名 | ✅ `Readonly<Record<Role, readonly Role[]>>`，值 `ADMIN:[A,SU,SA]` / `SUPERVISOR:[SU,SA]` / `SALES:[SA]` —— `packages/shared/src/enums/role.enum.ts:19-23` |
| `Role` 类型 | ✅ `type Role = (typeof ROLE)[keyof typeof ROLE]` = `'ADMIN' \| 'SUPERVISOR' \| 'SALES'` —— `packages/shared/src/enums/role.enum.ts:5-11` |
| `ROLE` 常量 | ✅ `ROLE.ADMIN` / `ROLE.SUPERVISOR` / `ROLE.SALES` —— `packages/shared/src/enums/role.enum.ts:5-9` |
| `ROLE_DATA_SCOPE` | ✅ `Readonly<Record<Role, DataScope>>` = `ADMIN:ALL` / `SUPERVISOR:SUPERVISED` / `SALES:SELF` —— `packages/shared/src/enums/role.enum.ts:45-49` |

| 其他登录态事实 | 出处 |
|---|---|
| store 字段全集：`accessToken` / `refreshToken` / `user` / `role` / `dataScope` | `apps/admin/src/stores/auth.ts:29-38` |
| `user` 结构：`{ id, account, role }` | `apps/admin/src/stores/auth.ts:12-16` |
| localStorage 键**只有 2 个**：`km_access_token`、`km_refresh_token` | `apps/admin/src/stores/auth.ts:9-10` |
| ⚠️ **角色与用户信息不落 localStorage**（文件头注释「token 与角色落 localStorage」与实现不符）；`setSession` 只写 2 个 token 键 | 注释 `stores/auth.ts:2` vs 实现 `stores/auth.ts:80-91` |
| ⚠️ **无任何会话恢复逻辑**：`setSession` 全仓仅登录页调用一次；`api/auth.ts` 的 `refresh()` **定义了但从未被调用** | `pages/login/index.tsx:22,28`（唯一调用点）；`api/auth.ts:31-33`（Grep 确认零调用方）；已构建产物 `dist/assets/index-DSS6kyER.js` 中 `auth/refresh` 字符串不存在，反向印证 |
| ⇒ **F5 刷新后 `role === null`、`user === null`**；连带后果：① `AppShell` 菜单因 `role !== null` 失败而**整条菜单清空**（12 条 meta 全部带 `requiredRole`，无一例外）；② 所有带 `requiredRole` 的路由被 `AuthGuard` 打回 `/`，而 `/` 自身 `requiredRole=SUPERVISOR` → 鉴权同样不通过，`<Navigate>` 渲染 `null` ⇒ **内容区空白** | 由 `stores/auth.ts:71-79` + `AppShell.tsx:22-23` + `AuthGuard.tsx:24-26` + `router/meta.ts:16,14-34` 推导 |
| 登出：`logout()` 清 2 个 token 键并把 5 个字段置空 | `apps/admin/src/stores/auth.ts:97-101` |

### 1.6 UI 组件库用法与排版惯例（逐页实读归纳）

| 惯例 | 证据（文件:行号） |
|---|---|
| 页面外壳：`<Space direction="vertical" size="middle" style={{ width: '100%' }}>` 包裹多个 `<Card>` | `pages/dashboard/index.tsx:68`；`pages/customers/index.tsx:271`；`pages/tasks/index.tsx:163`；`pages/templates-custody/index.tsx:129` |
| 卡片标题：`<Card title={<Title level={4}>…</Title>}>`；顶部说明文案用 `<Paragraph type="secondary">` | `pages/dashboard/index.tsx:69-74`；`pages/logs/index.tsx:93,105-107` |
| 顶部解构：`const { Title, Paragraph, Text } = Typography;`（模块级） | `pages/dashboard/index.tsx:15`；`pages/customers/index.tsx:51`；`pages/logs/index.tsx:24` |
| 表格：`<Table size="small" pagination={{ pageSize: 50 }} />`，列类型 `ColumnsType<T>` from `antd/es/table` | `pages/logs/index.tsx:142-149`；`pages/dashboard/index.tsx:121-127` |
| 栅格：`<Row gutter={[12,12]}>` + `<Col xs={24} md={8}>`（响应式两栏） | `pages/dashboard/index.tsx:75-83, 86-117` |
| 分页页签：antd `<Tabs items={[{ key, label, children }]}>` | `pages/communications/index.tsx:140-175`；`pages/customers/index.tsx:329-339` |
| 详情：`<Descriptions column={1} bordered size="small">` / `<Drawer width={560}>` / `<Modal>` / `<List size="small">` | `pages/customers/index.tsx:304-342`；`pages/tasks/index.tsx:213-232` |
| 警示：`<Alert type="warning" showIcon message=… description=… />` | `pages/templates-custody/index.tsx:132-136`；`pages/performance/rules/index.tsx:151`（客户资料页自 V2.1 起不再使用 Alert） |
| 错误处理统一：`message.error(error instanceof BizError ? error.message : '中文兜底文案')` | `pages/dashboard/index.tsx:35-38`；`pages/logs/index.tsx:65-68`；`pages/customers/index.tsx:87-89` |
| 数据页刷新唯一入口 `useWsEvent` + `useQuery`/`useQueryClient.invalidateQueries` | `pages/dashboard/index.tsx:23-33`；`hooks/useWsEvent.ts:31-54` |
| 二次确认：`Popconfirm` / 需 `confirmToken` + `changeReason` 的 `Modal` 表单 | `pages/templates/index.tsx`（Popconfirm）；`pages/templates-custody/index.tsx:150-186` |
| **组件级 CSS import 无先例**：全仓仅 `main.tsx:11` 一处 `import './index.css'` ⇒ 打印样式表建议**新建独立 CSS 文件**并由指南页 import（Vite 原生支持），不污染全局 | `apps/admin/src/main.tsx:11`；Grep 全仓仅此一处 |

### 1.7 API 客户端约定（**指南页零请求，仅供内容校验对照**）

| 事实 | 出处 |
|---|---|
| axios 单实例 `api`，`baseURL = ${VITE_API_BASE_URL ?? ''}${APP_CONTRACT.GLOBAL_PREFIX}` = `/api/v1`，`timeout=15000` | `apps/admin/src/api/client.ts:31-38` |
| 请求拦截器从 `localStorage['km_access_token']` 注入 `Authorization: Bearer …` | `apps/admin/src/api/client.ts:40-46` |
| 响应信封 `{ code, message, data }`；`code !== ERROR_CODE.OK` 一律抛 `BizError` | `apps/admin/src/api/client.ts:48-70` |
| helper：`apiGet` / `apiGetNullable` / `apiPost` / `apiPostVoid` / `apiPut` / `apiDelete` | `apps/admin/src/api/client.ts:81-115` |
| **前端 api 层调用路径（无 `/api/v1` 前缀）**：静态路径 22 条 + 模板字符串动态路径 | `apps/admin/src/api/*.ts` 全量提取，见 §7.3 表 |

### 1.8 shared 常量与后端角色判定（**准确口径**）

| 常量 / 函数 | 定义位置 | 精确语义 |
|---|---|---|
| `ROLE` / `type Role` / `ALL_ROLES` | `packages/shared/src/enums/role.enum.ts:5-13` | `'ADMIN' \| 'SUPERVISOR' \| 'SALES'` |
| `ROLE_PERMISSION_SUPERSET` | `packages/shared/src/enums/role.enum.ts:19-23` | `ADMIN:[A,SU,SA]`、`SUPERVISOR:[SU,SA]`、`SALES:[SA]` |
| `roleAllows(actor, required)` | `packages/shared/src/enums/role.enum.ts:32-34` | 超集判定，**非字符串序** |
| `DATA_SCOPE` / `ROLE_DATA_SCOPE` | `packages/shared/src/enums/role.enum.ts:37-49` | `SELF / SUPERVISED / ALL` |
| `PERMISSION` / `PERMISSION_MIN_ROLE` / `permissionAllows` | `packages/shared/src/constants/permission.constant.ts:10-53, 64-107, 110-112` | 26 个细粒度权限点 + 最小角色 |
| `APP_CONTRACT` | `packages/shared/src/constants/defaults.constant.ts:269-275` | `VERSION='2.1.0'`、`GLOBAL_PREFIX='/api/v1'` |
| **浏览器入口** `index.browser.ts` | `packages/shared/src/index.browser.ts` | 新增 shared 文件必须**同时**改 `index.ts` 与 `index.browser.ts` ⇒ **指南内容不落 shared** |
| vite 别名 | `apps/admin/vite.config.ts:12-15` | `@keimai/shared` → `packages/shared/src/index.browser.ts` |
| 后端装饰器 | `apps/api/src/common/decorators/roles.decorator.ts:8-11` | `@RequireRoles(...roles)`；空数组默认 `[ADMIN]` |
| 后端守卫 | `apps/api/src/common/guards/roles.guard.ts:32-51` | `required` 为空 → 放行；否则列表内 **OR 语义**；不满足抛 `BizException(40301)` |
| JWT 载荷 | `apps/api/src/common/guards/jwt-auth.guard.ts:14-21` | `{ sub, account, role, supervisorId, tokenId, type:'access' }` —— **载荷里带 role** |
| 全局守卫装配 | `apps/api/src/app.module.ts:11,15-17` | `APP_GUARD` = `JwtAuthGuard` + `RolesGuard` |
| 已有 `@Public()` 的 refresh 端点 | `apps/api/src/modules/auth/auth.controller.ts:20-24` | `POST /auth/refresh` —— **零后端改动即可用于会话恢复** |

### 1.9 工程约束

| 约束 | 出处 |
|---|---|
| TS `strict: true` + `noUncheckedIndexedAccess: true` ⇒ **数组下标访问返回 `T \| undefined`** | `tsconfig.base.json:6,8,11` |
| ESLint：`no-explicit-any: warn`；`no-unused-vars: warn`（`argsIgnorePattern:'^_'`） | `.eslintrc.cjs:24-25` |
| Prettier：`singleQuote` / `trailingComma:all` / `printWidth:100` / `tabWidth:2` / `semi` / `lf` / `arrowParens:always` | `.prettierrc` |
| admin 已有 `vitest@^2.0.5` + `@testing-library/react`，脚本 `vitest run --passWithNoTests`，但**无 `vitest.config.ts`、无 jsdom 依赖** ⇒ 目前只能跑**纯函数**单测 | `apps/admin/package.json:37-38,41,47` |
| `docs/`、`mobile/` 被 ESLint 忽略 | `.eslintrc.cjs:16-17` |

---

## 2. PM 提出的「代码事实校正」核实结论（**已实读确认，PM 说法成立**）

PM 指出：「实际后台页面的角色可见性 **不等于** 系统设计文档。例：`/tags`、`/performance/*`、`/templates*` 在 `meta.ts` 里是 `requiredRole: ROLE.SALES`，三个角色的菜单都能看到；真正的写操作门槛是在**页面内**用 `roleAllows` 判断 + 后端 `@RequireRoles` 二次收紧。」

**核实结论：完全属实。** 逐条证据：

| 路由 | `meta.ts` 的 `requiredRole` | 菜单可见性（实际） | 写操作门槛（页面内） | 写操作门槛（后端） |
|---|---|---|---|---|
| `/` 看板 | `ROLE.SUPERVISOR` | ADMIN + SUPERVISOR | — | `GET /dashboard/daily` `@RequireRoles(SALES,SUPERVISOR,ADMIN)`（`dashboard.controller.ts:15`） |
| `/customers` 客户 | `ROLE.SALES` | **三角色全可见** | `canManage = roleAllows(role, ROLE.SUPERVISOR)`（`customers/index.tsx:81`）；`canPlain = roleAllows(role, ROLE.ADMIN)`（:80） | import/assign/recycle `@RequireRoles(ADMIN, SUPERVISOR)`（`customer.controller.ts:45,67,81`） |
| `/pool` 公共池 | `ROLE.SALES` | **三角色全可见** | — | 无 `@RequireRoles`（`pool.controller.ts:6-10`） |
| `/tasks` 任务 | `ROLE.SUPERVISOR` | ADMIN + SUPERVISOR | `canManage = roleAllows(role, ROLE.SUPERVISOR)`（`tasks/index.tsx:39`） | 同 assign/recycle |
| `/tags` 标签 | `ROLE.SALES` | **三角色全可见** | 字典 CRUD 仅 ADMIN（`tags/index.tsx` 用 `roleAllows`） | 字典写 `@RequireRoles(ADMIN)`（`tag.controller.ts:37,46,55`） |
| `/communications` 沟通 | `ROLE.SALES` | **三角色全可见** | — | 无 `@RequireRoles`（`follow-up.controller.ts:9-10`） |
| `/performance/rules` | `ROLE.SALES` | **三角色全可见** | `canWrite = roleAllows(role, ROLE.ADMIN)`（`performance/rules/index.tsx:46`） | `PUT /performance/rules` `@RequireRoles(ADMIN)`（`performance.controller.ts:28`） |
| `/performance/results` | `ROLE.SALES` | **三角色全可见** | 写操作仅 ADMIN（页面内判定） | confirm/pay/new-version `@RequireRoles(ADMIN)`（`performance.controller.ts:90,99,115`） |
| `/templates` 模板库 | `ROLE.SALES` | **三角色全可见** | `canWrite = roleAllows(role, ROLE.SUPERVISOR)`；`isAdmin = roleAllows(role, ROLE.ADMIN)`（`templates/index.tsx:62-63`） | assign/publish/archive/set-default/force-offline `@RequireRoles(ADMIN)`（`template.controller.ts:188,207,178,169,159`） |
| `/templates/my` 我的模板 | `ROLE.SALES` | **三角色全可见** | 仅本人私有域 | — |
| `/templates/custody` 离职代管 | `ROLE.ADMIN` | **仅 ADMIN** | — | `GET /templates/admin-custody` `@RequireRoles(ADMIN)`（`template.controller.ts:71`） |
| `/logs` 日志 | `ROLE.SUPERVISOR` | ADMIN + SUPERVISOR | — | `@RequireRoles(SUPERVISOR, ADMIN)` 类级（`log.controller.ts:12`） |

**⇒ 对指南设计的直接结论**：

1. **`meta.ts` 的 `requiredRole` 表达的是「菜单可见性 + 页面准入」，不是「写操作权限」**；
2. **章节可见性必须用显式枚举，不能沿用 `requiredRole` 的超集推导**（PRD 已裁决，与代码事实一致）—— 否则 ADMIN 会读到「仅本人生效」这类只对 SALES 成立的措辞；
3. **页面级门槛仍用 `requiredRole`**（超集语义，`AuthGuard` 唯一判定入口）—— 两套语义分属两层，互不混用。

---

## 3. PRD 已定口径 → 架构落地映射（PRD 定稿，不可再议）

| PRD 口径 | 架构落地 | 依据 |
|---|---|---|
| 路由 `/guide`，菜单标题「操作指南」 | `ROUTE_META` 末尾追加 `{ path: '/guide', title: '操作指南' }` —— ⚠️ **不设 `requiredRole`**（PRD V2.1 R1，见 §12.3.1） | §1.2、§1.4、§12.3.1 |
| 菜单置于最末位 | `ROUTE_META` 数组末尾 ⇒ `map` 保序 ⇒ 菜单最右 | `AppShell.tsx:21-24` |
| **`requiredRole` 不设** ⇒ 三角色菜单恒可见 **且 F5 后仍可达** | `AppShell.tsx:23` 的 `requiredRole === undefined` 分支恒真 ⇒ 不过 `role !== null` 检查；`AuthGuard.tsx:24` 的 `requiredRole !== undefined` 为假 ⇒ 不判角色 | §12.3.1 |
| 纯前端静态，**后端零改动** | `apps/api` 零 diff；指南页不发任何请求 | §1.7；验收第 49 条 |
| 内容源 `pages/guide/content/*.ts`（common / customer-pool / comms-tags / performance / template-log + index.ts） | 按主题拆 5 个内容文件 + 1 个 barrel，见 §7.1 | PRD 定稿 |
| 单页：左侧锚点目录 + 右侧折叠卡片 | `antd Anchor` + `antd Collapse`（均已在 antd 5.29.3 中，零新增依赖） | §1.1 |
| 不用分页签、不做多页 | 页面内**不使用** `Tabs`；仅一个 `<Outlet/>` 承载 | PRD 定稿 |
| 每章节三段：是什么 / 怎么做 / 注意什么 | `blocks[]` 的 `kind: 'what' \| 'how' \| 'caution'`，每章恰各 1 个 | PRD 定稿 |
| 步骤里写界面真实按钮名 | 步骤文案须与页面真实 `<Button>` 文案逐字一致 —— 已建立对照表见 §5.3 | 逐页实读 |
| `roles` 显式枚举，**禁用超集推导** | `GuideVisibility.roles: readonly Role[]`，用 `includes()` 精确匹配 | §2 结论 2 |
| 章节级 + 块级两级 `roles` | `GuideChapter.roles` + `GuideBlock.roles` | PRD 定稿 |
| 按当前 `useAuthStore.role` 过滤 | `useAuthStore((state) => state.role)`（§1.5） | `stores/auth.ts:33` |
| 可见章节数 ADMIN 14 / SUPERVISOR 13 / SALES 10（14 章 `g0`~`g13`） | **严格嵌套成立、解唯一**，见 §4.1 与 §12.3.4 | PRD V2.1 定稿 |
| 每章带 `relatedPages` + `relatedApis` 用于机器校验 | `GuideChapter.relatedPages: readonly string[]` + `relatedApis: readonly string[]` | PRD 定稿 |
| 不做 PDF/Excel 导出 | 页面**不引入**任何导出逻辑；既有导出审批体系不触碰 | PRD 定稿 |
| P1 只做浏览器打印 | `window.print()` + 打印样式表（新建独立 CSS，不污染全局） | PRD 定稿；§1.6 |
| 不做 APP 端 / 内容管理后台 / 全文检索 / 问答机器人 | 页面不引入任何相关依赖与代码 | PRD 定稿 |
| **不做阅读行为埋点** | **不引入任何埋点/上报调用**；页面零请求天然满足 | PRD 定稿 |
| 零请求、零轮询 | **不引入** `useWsEvent`、**不引入** `setInterval`/定时器、**不 import** `api/client.ts` | PRD 定稿；验收第 43 条 |
| 未开放能力不得写进正文，只在管理员章「注意什么」以一条说明 | 静态校验 **C6** 关键词黑名单兜底（第二道防线），见 §12.3.8 | PRD 定稿 |

### 3.1 「未开放能力」清单（**代码核实**）

PRD 点名的 6 项未开放能力，逐一在代码中核实其真实状态：

| PRD 名称 | 后端存在？ | 前端页面存在？ | 结论 |
|---|---|---|---|
| 阈值配置页 | ✅ `apps/api/src/modules/threshold/`（`@Controller('thresholds')`，`threshold.controller.ts:17`） | ❌ `apps/admin/src/pages/` 无 thresholds 目录；前端无任何 `thresholds` 调用 | **未开放**，不得写入正文 |
| 通话明细 | ✅ `apps/api/src/modules/call/`（`@Controller('calls')`，`call.controller.ts:14`） | ⚠️ 前端有 `pages/communications/index.tsx:143` 的「通话」Tab，但内容是 `<Empty description="通话明细 REST 由 B3 批次（MG1 上半）接入；本页不做任何周期拉取。" />` ⇒ **占位未接** | **未开放**，不得写入正文 |
| 导出审批 | ❌ 无 `export` 模块（Grep `apps/api/src/modules/` 无 `export` 目录；`export.enum.ts` 只是 shared 的字段枚举） | ❌ | **未开放** |
| 微信验证管理 | ❌ 无对应模块（`wechat` 仅作为客户字段 `wechat_id` 存在，`customer.entity.ts:35`） | ❌ | **未开放** |
| 用户管理 | ✅ `apps/api/src/modules/user/user.controller.ts:11`（`@Controller('users')` 类级 `@RequireRoles(ADMIN)`） | ❌ 前端无 users 页面 | **未开放**，不得写入正文 |
| 回流记录查询 | ✅ `apps/api/src/modules/return/return.controller.ts:9`（`@Controller('returns')`，`@RequireRoles(SALES,SUPERVISOR,ADMIN)`）+ 前端 `api/return.ts` 已封装 | ❌ 前端**无 returns 页面**（只有 api 封装，无页面调用） | **未开放**，不得写入正文 |

> ⚠️ **特别提醒**：`/returns` 与 `/calls` 有 API 封装但**无前端页面**，静态校验若只查「API 是否存在」会误判为已开放 ⇒ **C6 必须以「前端有无对应页面」为准**，不能只看后端接口。

---

## 4. 章节可见性矩阵（PRD V2.1 定稿 · 解唯一 · 严格嵌套成立）

> ⚠️ **本节已于 2026-12-08 按 PRD V2.1 更正。** 此前版本基于 **V2.0 的过期计数 13/11/9**，曾得出「6 组可行解 / 不可嵌套」的结论 —— **该结论不成立**，已作废。PRD V2.1 已把章节数修订为 **ADMIN 14 / SUPERVISOR 13 / SALES 10**（见 `docs/产品需求_增量V2.0.md` §12.4.2 与附录 E）。

### 4.1 定稿矩阵（唯一解，无需枚举）

| 角色 | 可见章节 id | 计数 | 缺失章节 |
|---|---|:-:|---|
| ADMIN | `g0 g1 g2 g3 g4 g5 g6 g7 g8 g9 g10 g11 g12 g13` | **14** | 无 |
| SUPERVISOR | `g0 g1 g2 g3 g4 g5 g6 g7 g8 g9 g10 g12 g13` | **13** | `g11`（离职代管，ADMIN 独享） |
| SALES | `g0 g2 g3 g5 g6 g7 g8 g9 g10 g13` | **10** | `g1`（看板）、`g4`（任务）、`g11`、`g12`（日志） |

### 4.2 嵌套性成立（比「计数」更强的断言）

```
SALES      = {g0..g13} \ {g1, g4, g11, g12}   → 10 章
SUPERVISOR = {g0..g13} \ {g11}                → 13 章
ADMIN      = {g0..g13}                        → 14 章

SALES ⊆ SUPERVISOR ?  True   （差集 = 空）
SUPERVISOR ⊆ ADMIN ? True   （差集 = 空）
⇒ 严格嵌套链成立：SALES ⊆ SUPERVISOR ⊆ ADMIN
```

**解的唯一性**：固定 SUPERVISOR（缺 `g11`）与 SALES（缺 `g1`/`g4`/`g11`/`g12`）后，
`SUPERVISOR ∪ SALES` = 13 章，ADMIN 的最小可见集合即为该 13 章；再加 ADMIN 独享的 `g11` 得 14 章 —— **唯一解**。
⇒ 内容编制**不需要在多组可行解中选择**，直接照上表落 `roles` 字面量数组即可。

> **注**：章节「可见」≠ 章节内所有操作「可执行」。同一章节内不同角色的操作差异写在**块级**（PRD §12.4.3），由块自身声明 `roles` 精确匹配。

### 4.3 归属来源：不是自由变量，由目标页 `requiredRole` 唯一决定

章节归属可从 `ROUTE_META` 的 `requiredRole` **反推**，不是人工指定 —— 这正是解唯一与嵌套成立的根源：

| 目标页 `requiredRole` | 章节归属（自动） | 对应章节 |
|---|---|---|
| `ROLE.ADMIN` | {ADMIN} | `g11` |
| `ROLE.SUPERVISOR` | {ADMIN, SUPERVISOR} | `g1` `g4` `g12` |
| `ROLE.SALES` | {ADMIN, SUPERVISOR, SALES} | `g2` `g3` `g5` `g6` `g7` `g8` `g9` `g10` |
| 无对应页 | {ADMIN, SUPERVISOR, SALES} | `g0` `g13` |

⇒ **内容源按此规则生成**，C2 的「可达性」断言与归属规则同源，天然不会漂移。

### 4.4 ⚠️ `/login` 越界引用已修正（PRD V2.2）

`/login` **不在 `ROUTE_META` 的 12 个 path 内**（它在 `router/index.tsx:29` 单独注册、公开路由、无 `requiredRole`）。
⇒ `g0-s1` 的 `relatedPages` **置空**（文案照常写登录步骤，不给跳转按钮）；`g0` 章的**章节级 `relatedApis`** 保留 `/auth/login` 等 4 条（接口层不受 `ROUTE_META` 约束）。
批量校验 26 个小节：25 个合法，仅此 1 处越界，已修正。

### 4.5 章节 `roles` 一致性自检清单（供内容编制逐条打勾）

| # | 检查项 | 判定 |
|---|---|---|
| 1 | 恰好 14 章，id 为 `g0`~`g13` 且**连续无空洞** | C1 |
| 2 | 每章 `roles` 非空，元素均 ∈ `{ADMIN, SUPERVISOR, SALES}`，且**无重复** | C2 |
| 3 | 可见集合**逐 id 精确匹配** §4.1 三组期望（admin 14 / supervisor 13 / sales 10），且断言 `SALES ⊆ SUPERVISOR ⊆ ADMIN` | C2 |
| 3b | 小节 id 满足 `^g\d{1,2}-s\d{1,2}$` 且全局唯一（**26 个**） | C1 |
| 4 | 每章恰有 3 个块，`kind` 分别为 `what` / `how` / `caution`，各 1 | C3 |
| 5 | 每章 `relatedPages` 非空，且**每个 path 存在于 `ROUTE_META`** | C4 |
| 6 | 每章 `relatedApis` 中的路径**能在后端 controller 装饰器中找到** | C5 |
| 7 | 正文无未开放能力关键词；无疑似真实手机号 | C6 / C7 |

---

## 5. 内容模型 TS 类型定义（**草案已作废 · 现行契约见 §12.6.3**）

> ⚠️ **本节是阶段一草案，已作废，不得据此实现。**
> 草案用的是「块内分字段」模型（`paragraphs` / `steps` / `cautions` + `GuideStep` / `GuideCaution` / `GuideImage`）；
> 阶段三**内容源已实际产出并逐字校验通过**，用的是**统一 `items` 数组**模型（`items: readonly string[]` + 可选 `sectionId`）。
> **现行唯一契约 = §12.6.3「引擎师-3 需实现的 `types.ts` 契约」**（内容源已按此生成）。
> 保留本节仅为记录草案演进；engineer-3 **请勿**照此实现。

### 5.1 核心类型（`apps/admin/src/pages/guide/types.ts`）—— **作废，见 §12.6.3**

```ts
import type { Role } from '@keimai/shared';

/** 块类型：是什么 / 怎么做 / 注意什么（PRD 定稿，每章恰各 1 个）。 */
export type GuideBlockKind = 'what' | 'how' | 'caution';

/** 章节/块的可见角色集合。**显式枚举**，不使用 ROLE_PERMISSION_SUPERSET 推导。 */
export interface GuideRoles {
  readonly roles: readonly Role[];
}

/** 「怎么做」块内的一条编号步骤。 */
export interface GuideStep {
  /** 步骤序号，从 1 开始，由渲染层生成；此处只放内容。 */
  readonly text: string;
  /** 界面真实按钮/字段名（逐字，与页面一致）。 */
  readonly target?: string;
  /** 操作要点/前置条件补充。 */
  readonly hint?: string;
}

/** 「注意什么」块内的一条提示。 */
export interface GuideCaution {
  readonly text: string;
  /** 严重度，决定 Alert 的 type。 */
  readonly level?: 'info' | 'warning' | 'danger';
}

/** 章节内的三段式内容块。 */
export interface GuideBlock {
  readonly kind: GuideBlockKind;
  /** 块级可见角色（PRD 定稿：章节级 + 块级两级）。 */
  readonly roles: readonly Role[];
  /** what 块：说明段落。 */
  readonly paragraphs?: readonly string[];
  /** how 块：编号步骤。 */
  readonly steps?: readonly GuideStep[];
  /** caution 块：注意事项。 */
  readonly cautions?: readonly GuideCaution[];
}

/** 一章指南。 */
export interface GuideChapter {
  /** 稳定 id，`g0`~`g13` 连续；C1 校验。 */
  readonly id: string;
  readonly title: string;
  /** 章节级可见角色；C2 校验。 */
  readonly roles: readonly Role[];
  /** 恰 3 个块，kind 各 1；C3 校验。 */
  readonly blocks: readonly GuideBlock[];
  /** 关联的后台页面路由，必须命中 ROUTE_META[].path；C4 校验。 */
  readonly relatedPages: readonly string[];
  /** 关联的后端接口路径（不含 /api/v1 前缀），须能在 controller 找到；C5 校验。 */
  readonly relatedApis: readonly string[];
  /** 配图占位（本期不落地实际图片，仅占位）。 */
  readonly image?: GuideImage;
  /** 内容更新时间，ISO 8601。 */
  readonly updatedAt: string;
}

/** 配图占位。 */
export interface GuideImage {
  /** 相对路径或资源 key；本期仅占位，不实际渲染图片。 */
  readonly src: string;
  readonly alt: string;
  /** 占位说明：本期不提供真实截图。 */
  readonly placeholder: boolean;
}

/** 整份指南文档。 */
export interface GuideDocument {
  /** 内容版本（独立于 APP_CONTRACT.VERSION，PRD 定稿：独立版本号）。 */
  readonly contentVersion: string;
  readonly updatedAt: string;
  readonly chapters: readonly GuideChapter[];
}
```

### 5.2 内容源文件结构（PRD 定稿路径）

```
apps/admin/src/pages/guide/
├── index.tsx                    # 页面组件（目录 + 折叠卡片 + 打印）
├── types.ts                     # 上述类型定义
├── model.ts                     # 纯函数：可见性过滤 / 目录生成 / 章节计数
├── guide.print.css              # 打印样式（@media print，隐藏目录与按钮）
└── content/
    ├── index.ts                 # barrel：聚合 14 章，导出 GUIDE_DOCUMENT
    ├── common.ts                # 通用章节（登录后可见 / 名词解释等）
    ├── customer-pool.ts         # 客户资料 + 公共池
    ├── comms-tags.ts            # 沟通记录 + 标签
    ├── performance.ts           # 绩效规则 + 结算单
    └── template-log.ts          # 模板库 + 我的模板 + 离职代管 + 操作日志
```

### 5.3 步骤文案「界面真实按钮名」对照表（**已逐页实读，供内容编制直接引用**）

> 步骤文案若写出不存在的按钮名 = 内容漂移。下列为各页**真实可见**的按钮/表单项文案。

| 页面 | 真实按钮 / 表单项文案 | 出处 |
|---|---|---|
| 客户资料 | 「导入 Excel」（`Button type="primary"`）/「下载导入模板」/「详情」/「轨迹」/「抢领」/「分配」/「回收」 | `pages/customers/index.tsx`（原 :283,203,211,219,227,239，行号已随 V2.1 改造漂移） |
| 客户详情 | Descriptions 字段（**V2.1 口径**）：法定代表人 / 手机号 / 企业名称 / 成立日期 / 注册地址 / 注册地址邮编 / 更多电话 / 微信 / 职务 / 备注 / 来源 / 业务员·池状态 / 状态·版本 | `pages/customers/index.tsx`（原 :313-327，行号已漂移） |
| 客户详情 Tab | 仅「明文手机号」（**仅 ADMIN**，内容只有号码；「脱敏信息」页签自 V2.1 起删除） | `pages/customers/index.tsx`（原 :334,254，行号已漂移） |
| 分配客户 Modal | 表单项「业务员 ID」「原因（可选）」 | `pages/customers/index.tsx:379,383` |
| 公共池 | 「详情」/「轨迹」/「抢领」 | `pages/pool/index.tsx` |
| 任务 | 「分配」/「回收」/「轨迹」；回收原因码占位符「如 POOL_RETURN_REASON」 | `pages/tasks/index.tsx:131,141,152,174` |
| 沟通记录 Tab | 「通话」/「跟进」/「待补录（n）」 | `pages/communications/index.tsx:144,151,163` |
| 跟进登记 | 「登记跟进」/「补录跟进」；表单项「客户 ID」「通话会话 ID」「小结（≥10 字）」「意向」「业务标签（1~5 个）」「下次跟进时间（ISO 8601，可选）」 | `pages/communications/index.tsx:154,167,187,194,201,215,222,250` |
| 标签 | 字典 CRUD 表单项见 `pages/tags/index.tsx` | `pages/tags/index.tsx` |
| 绩效规则 | 表单项「月份」「作用范围」「作用对象」「底薪」「日目标」「月目标」「变更原因」「立即重算」 | `pages/performance/rules/index.tsx` |
| 结算单 | 「确认」/「发放」/「新建版本」 | `pages/performance/results/index.tsx` |
| 模板库 | 「新建」「编辑」「删除」「变更历史」「附件」 | `pages/templates/index.tsx` |
| 离职代管 | 「公开 PUBLIC」「指派 SALES」「指派 SUPERVISOR」；二次确认表单项「确认令牌（二次确认）」「变更原因」「接收人 ID」 | `pages/templates-custody/index.tsx:115,118,121,163,170,177` |
| 日志 | 筛选占位符「动作 action」「目标 target」「操作人 ID」「起始日期」「结束日期」 | `pages/logs/index.tsx:112,118,124,129,134` |

### 5.4 纯函数层（`apps/admin/src/pages/guide/model.ts`）

```ts
/** 章节级 + 块级两级可见性过滤（精确匹配，非超集）。 */
export function isRoleVisible(roles: readonly Role[], role: Role | null): boolean;
export function visibleChapters(doc: GuideDocument, role: Role | null): readonly GuideChapter[];
export function visibleBlocks(chapter: GuideChapter, role: Role | null): readonly GuideBlock[];

/** 目录项（左侧 Anchor）。 */
export function buildToc(chapters: readonly GuideChapter[]): readonly GuideTocItem[];

/** 章节计数（顶部条「可见章节数」）。 */
export function countVisible(doc: GuideDocument, role: Role | null): number;
```

> **为何纯函数**：admin 无 jsdom（§1.9），纯函数是唯一低成本可测路径；且语义集中，杜绝页面内手写 `role === 'ADMIN'` 字面量（违反 shared「单一来源、禁止硬编码」铁律，`packages/shared/src/enums/role.enum.ts:1-4`）。

---

## 6. 角色过滤的实现层次（PRD 定稿 + 代码依据）

### 6.1 结论

**前端静态内容 + 前端显式角色枚举过滤；后端不下发。** PRD 已裁决，与 §2 代码事实一致。

### 6.2 两套语义的严格分层（本设计最易实现错的一点）

| 层次 | 语义 | 判定函数 | 用途 |
|---|---|---|---|
| **页面准入**（`ROUTE_META.requiredRole`） | **超集语义**：ADMIN ⊃ SUPERVISOR ⊃ SALES | `roleAllows(actor, required)`（`role.enum.ts:32-34`） | 菜单可见性 + `AuthGuard` 路由准入。**唯一判定入口，保持不变** |
| **内容编排**（`GuideChapter.roles` / `GuideBlock.roles`） | **精确成员匹配**：`roles.includes(role)` | `isRoleVisible()`（新增纯函数） | 章节/块可见性。**禁止**用 `roleAllows` / `ROLE_PERMISSION_SUPERSET` 推导 |

> **反例说明**：若误用超集语义推导章节可见性，ADMIN 会因 `roleAllows(ADMIN, SALES)=true` 而看到「仅本人可见」这类只对 SALES 成立的措辞 —— 与 §2 的代码事实（`/templates/my` 私有域、`/performance/results` 写操作仅 ADMIN 等）冲突，措辞将失真。

### 6.3 关联页面链接的目标页可见性（与内容可见性**分开判定**）

「打开对应页面」按钮跳 `relatedPages` 中的真实路由。目标页是否可达由 **`AuthGuard` 按 `requiredRole`（超集语义）** 决定 —— 这与章节自身的 `roles`（精确匹配）是**两件事**：

- 章节对 ADMIN 可见，但其中某条 `relatedPages` 指向 `/templates/custody`（仅 ADMIN）⇒ ADMIN 可点，**安全**；
- 章节对 SALES 可见，且其 `relatedPages` 只含 SALES 可达页面 ⇒ **安全**；
- **风险场景**：若把 ADMIN 独享页（如 `/templates/custody`、`/logs`）写进 SALES 可见章节的 `relatedPages`，SALES 点击后会被 `AuthGuard` 静默打回 `/`（`AuthGuard.tsx:24-26`）⇒ 体验割裂。

**⇒ 落地要求**：内容编制时，每章 `relatedPages` 必须**只包含该章 `roles` 中所有角色都能进入的页面**。静态校验 **C4 扩展为**：对每章的每个 `relatedPages` 路径，取该页 `requiredRole`（若非 `undefined`），校验其**在章节 `roles` 中每个角色下均 `roleAllows` 通过**。这是可机器判定的（C4 由「存在性」升级为「存在性 + 全体角色可达」）。

---

## 7. 落地清单（阶段一版本 · **已被 §12.3.5 取代**）

> ⚠️ 本章为阶段一（PRD V2.0 口径）版本，保留作追溯用。
> **阶段二权威清单见 §12.3.5**：文件数由「新增 8」修正为「**新增 10**」（`content/` 拆 5 文件 + 打印样式表），`meta.ts` 由 +1 行修正为 **+2 行**（含「不设 `requiredRole`」的原因注释），且 `requiredRole` 口径已按 PRD V2.1 R1 改为**不设**。

### 7.1 文件清单（**新增 8 + 修改 2** · 阶段一版本）

| # | 文件 | 动作 | 行数量级 | 说明 |
|---|---|---|---|---|
| 1 | `apps/admin/src/pages/guide/index.tsx` | **新增** | ~220–280 | 页面组件：左侧 `Anchor` 目录 + 右侧 `Collapse` 卡片 + 顶部角色/数据范围/可见章节数条 + 打印按钮 |
| 2 | `apps/admin/src/pages/guide/types.ts` | **新增** | ~90–110 | §5.1 全部类型定义 |
| 3 | `apps/admin/src/pages/guide/model.ts` | **新增** | ~70–90 | §5.4 纯函数 |
| 4 | `apps/admin/src/pages/guide/guide.print.css` | **新增** | ~40–60 | `@media print`：隐藏左侧目录、按钮、锚点；卡片展开全部 |
| 5 | `apps/admin/src/pages/guide/content/index.ts` | **新增** | ~40–60 | barrel：聚合 14 章 → `GUIDE_DOCUMENT` |
| 6 | `apps/admin/src/pages/guide/content/common.ts` | **新增** | ~150–220 | 通用章节（登录与角色说明、名词解释） |
| 7 | `apps/admin/src/pages/guide/content/customer-pool.ts` | **新增** | ~180–260 | 客户资料 + 公共池 |
| 8 | `apps/admin/src/pages/guide/content/comms-tags.ts` | **新增** | ~180–260 | 沟通记录 + 标签 |
| 9 | `apps/admin/src/pages/guide/content/performance.ts` | **新增** | ~160–240 | 绩效规则 + 结算单 |
| 10 | `apps/admin/src/pages/guide/content/template-log.ts` | **新增** | ~180–260 | 模板库 + 我的模板 + 离职代管 + 操作日志 |
| 11 | `apps/admin/src/router/meta.ts` | **修改** | **+2 行** | 数组**末尾**追加 `{ path: '/guide', title: '操作指南' }` **（不设 `requiredRole`）+ 一行原因注释** |
| 12 | `apps/admin/src/router/index.tsx` | **修改** | **+2 行** | `import { GuidePage } from '../pages/guide';` + children 追加 `{ path: 'guide', element: guarded('/guide', <GuidePage />) }`（置于 `'*'` 之前） |
| 13 | `tests/verify_guide_content.py` | **新增**（**QA 承接**） | ~300–420 | C1~C8 静态校验，判定逻辑见 §7.4 |

**不改动**：`apps/api/**`（**零 diff**，验收第 49 条）、`packages/shared/**`、`apps/admin/src/api/**`、`apps/admin/src/stores/**`、`apps/admin/src/components/AppShell.tsx`、`apps/admin/src/index.css`、`apps/admin/package.json`、`deploy/**`。

> **为什么 `AppShell.tsx` 不改**：菜单由 `ROUTE_META` 直接 `map` 生成（§1.4 已实读确认），加一条 meta 即自动出菜单项、跳转、选中高亮。**不得**为了指南页去改 `AppShell`（PRD 定稿：「沿用既有机制，不要另起炉灶」）。

### 7.2 路由挂载（精确到行）

`apps/admin/src/router/meta.ts` —— 在 `ROUTE_META` 数组**末尾**追加（末尾 = 菜单最右）：

```
{ path: '/guide', title: '操作指南' }
```

> ⚠️ **该条目故意不写 `requiredRole`**（PRD V2.1 R1）。原因：`requiredRole` 一旦非空，`AuthGuard.tsx:24` 会在 `role === null` 时把用户打回 `/`，`AppShell.tsx:23` 也会把该菜单项过滤掉 —— 而 F5 刷新后 `role` 恒为 `null`（既有缺陷 #67）⇒ 指南页将**永远打不开、入口永远消失**。**请勿"补齐"为 `ROLE.SALES`。** 静态校验 **C8** 会断言该键**不存在**。

`apps/admin/src/router/index.tsx` —— 在 `children` 中、`{ path: '*' }` **之前**插入：

```
{ path: 'guide', element: guarded('/guide', <GuidePage />) }
```

**核验点**：
- `guarded('/guide', …)` 传**绝对路径**，与 `ROUTE_META` 的 `path: '/guide'` 对齐（与既有 12 条同口径，`router/index.tsx:37-57`）；
- **不设 `requiredRole`** ⇒ `AuthGuard` 只校验 `accessToken` ⇒ 三角色均可进，**F5 后仍可进**（§12.3.1）；
- 未登录访问 ⇒ 外层 `AuthGuard` 跳 `/login` 带 `state.from='/guide'` ⇒ 登录后既有逻辑回跳 `/guide`（§1.3 实读确认，**不新增鉴权代码**）。

### 7.3 `relatedApis` 路径格式（**必须与后端 controller 装饰器逐字对齐**，否则 C5 FAIL）

**格式约定**：`relatedApis` **不含 `/api/v1` 前缀**（前缀由 `api/client.ts:36` 的 `baseURL` 统一拼接），与 `apps/admin/src/api/*.ts` 的调用写法一致。

**后端 controller 实测路径全集**（`@Controller('x')` + `@Get/@Post/@Put/@Delete('y')` 拼接，全局前缀 `/api/v1` 由 `app.config.ts:41` + `main.ts:22` 注入）：

| controller 文件 | 拼接后路径 | 角色门槛 |
|---|---|---|
| `auth/auth.controller.ts:10` | `/auth/login`、`/auth/refresh`、`/auth/nonce`、`/auth/logout` | 前三者 `@Public()` |
| `call/call.controller.ts:14` | `/calls/token`、`/calls/report`、`/calls`、`/calls/:id` | 全 `@RequireRoles(SALES,SUPERVISOR,ADMIN)` |
| `customer/customer.controller.ts:17` | `/customers`、`/customers/pool`、`/customers/:id`、`/customers/:id/trajectory`、`/customers/import`、`/customers/:id/claim`、`/customers/:id/assign`、`/customers/:id/recycle` | import/assign/recycle = `@RequireRoles(ADMIN,SUPERVISOR)`；其余无 |
| `dashboard/dashboard.controller.ts:10` | `/dashboard/daily`、`/dashboard/daily/snapshots` | `@RequireRoles(SALES,SUPERVISOR,ADMIN)` |
| `follow-up/follow-up.controller.ts:9` | `/follow-ups`、`/follow-ups/:id` | 无 |
| `performance/performance.controller.ts:14` | `/performance/rules`、`/performance/rules/immediate-recalc`、`/performance/my`、`/performance/results`、`/performance/results/:id/confirm`、`/performance/results/:id/pay`、`/performance/results/:id/new-version` | 写操作 = `@RequireRoles(ADMIN)`；读 = 三角色 |
| `pool/pool.controller.ts:6` | `/pool` | 无 |
| `return/return.controller.ts:9` | `/returns` | `@RequireRoles(SALES,SUPERVISOR,ADMIN)` —— ⚠️ **前端无页面，指南不得引用** |
| `tag/tag.controller.ts:21` | `/tags/dictionary`、`/tags/system`、`/tags/dictionary/:id`（POST/PUT/DELETE） | 字典写 = `@RequireRoles(ADMIN)` |
| `tag/tag.controller.ts:66` | `/customers/:id/tags`、`/customers/:id/tags/remove` | 无 |
| `template/template.controller.ts:29` | `/templates`、`/templates/defaults`、`/templates/visible`、`/templates/resolve`、`/templates/admin-custody`、`/templates/:id`、`/templates/:id/change-logs`、`/templates/:id/attachments`、`/templates/:id/attachments/:attachmentId/url`、`/templates/:id/disable`、`/templates/:id/enable`、`/templates/:id/force-offline`、`/templates/:id/set-default`、`/templates/:id/archive`、`/templates/:id/assign`、`/templates/:id/publish` | admin-custody/force-offline/set-default/archive/assign/publish = `@RequireRoles(ADMIN)` |
| `threshold/threshold.controller.ts:17` | `/thresholds/effective`、`/thresholds/global`、`/thresholds/customers/:id`、`/thresholds/change-logs` | 写 = ADMIN —— ⚠️ **前端无页面，指南不得引用** |
| `user/log.controller.ts:11` | `/logs` | 类级 `@RequireRoles(SUPERVISOR,ADMIN)` |
| `user/user.controller.ts:11` | `/users`、`/users/:id` | 类级 `@RequireRoles(ADMIN)` —— ⚠️ **前端无页面，指南不得引用** |

> **`relatedApis` 写法建议**：静态资源用具体路径（`/customers/import`、`/performance/rules`）；带 `:id` 的动态路径**建议不写进 `relatedApis`**（避免 C5 需要做路径归一化），只保留该章节最具代表性的静态接口。若必须写动态路径，**C5 需做归一化**（把 `:id` 视为通配）。

### 7.4 静态校验脚本 C1~C8 可实现性（QA 承接）· **阶段一版本，已被 §12.3.8 取代**

> ⚠️ **本节的 C 编号是阶段一（PRD V2.0 口径）版本，与 PM V2.2 定稿表不一致**（V2.0 与 V2.1/V2.2 曾**两套编号并存**：V2.0 附录 C 的 C7=「无 `setInterval`/业务 API 调用」、C8=「`requiredRole` = `ROLE.SALES`」；§0.5 表格的 C7=「先剥字段再扫正文」、C8=「内容自洽」）。
> ⇒ **权威表见 §12.3.8**（PM V2.2 定稿，C8 为「指南接入形态 + 内容自洽」三合一，C7 = 无疑似手机号）。本节仅作追溯保留。

| 检查项 | 判定逻辑要点 | 可自动校验？ | 数据源 |
|---|---|---|---|
| **C1 章节 id 唯一连续** | 收集全部 `GuideChapter.id` ⇒ 集合必须恰好 = `{g0..g13}`（14 个），无重复、无缺号、无多余 | ✅ 全自动 | `content/*.ts` 正则/解析 |
| **C2 roles 取值合法 + 可见数** | ① 每章 `roles` 非空、元素 ∈ `{ADMIN,SUPERVISOR,SALES}`、无重复；② 块级 `roles` 同规则；③ 计数：admin=14 / supervisor=13 / sales=10；④ **可见集合嵌套** `SALES ⊆ SUPERVISOR ⊆ ADMIN`（PRD V2.1 下成立，可加此更强断言） | ✅ 全自动 | `content/*.ts` |
| **C3 三段块齐备** | 每章 `blocks` 长度恰 3，`kind` 集合恰 = `{what, how, caution}`；`how` 块 `steps` 非空；`caution` 块 `cautions` 非空；`what` 块 `paragraphs` 非空 | ✅ 全自动 | `content/*.ts` |
| **C4 relatedPages 合法** | ① 每个 path ∈ `ROUTE_META[].path`（**扫描 `apps/admin/src/router/meta.ts` 的 `path:` 字面量**）；② **增强校验**：该页 `requiredRole`（若非 `undefined`）须对本章 `roles` 中**每个角色**都 `roleAllows` 通过 | ✅ 全自动 | `content/*.ts` + `router/meta.ts` |
| **C5 relatedApis 存在** | 每个 api path 能在 `apps/api/src/modules/**/*.controller.ts` 中由 `@Controller('x')` + `@Get/@Post/@Put/@Delete('y')` 拼出；**归一化**：`:id` / `${id}` 视为同一段 | ✅ 全自动（需路径归一化） | `content/*.ts` + `apps/api/src/modules/` |
| **C6 无未开放能力关键词** | 正文（`paragraphs`/`steps`/`cautions` 文本）不得出现：阈值配置、通话明细、导出审批、微信验证、用户管理、回流记录（**白名单例外**：ADMIN 章「注意什么」块内允许出现，且必须成组出现 6 项中的「以下能力后台尚未开放」表述） | ✅ 全自动（关键字 + 上下文规则） | `content/*.ts` |
| **C7 无疑似真实手机号** | 正文中不得出现连续 11 位数字（`(?<!\d)1\d{10}(?!\d)`）；**允许**项目既有脱敏格式 `138****2337`（`aes-gcm.service.ts:42-45` 的 `mask()` 产出形如 `前3位****后4位`） | ✅ 全自动（正则） | `content/*.ts` |
| **C8 内容自洽性** | ① `relatedPages` 与 `relatedApis` 非空且互相不矛盾（每章至少 1 page + 1 api）；② `contentVersion` 存在且为 `x.y.z` 形态；③ 每章 `updatedAt` 为 ISO 8601 | ⚠️ ① ③ 全自动；② 形态自动、**版本一致性需人工确认** | `content/*.ts` |

**需人工确认、无法自动判定的部分（明确列出，避免 QA 误以为脚本能覆盖）**：

| 项 | 原因 | 建议人工动作 |
|---|---|---|
| 步骤文案中的**界面按钮名是否真实存在** | 需把文案与页面 `<Button>` 逐字比对，脚本无法反推 UI 文案 | 用 §5.3 对照表逐章人工过一遍 |
| 文案与**页面实际行为**是否一致（如「回收原因码可选」而非必填） | 语义判断 | 评审时对照 §5.3 出处列 |
| 章节 `roles` 的可见性分布 | **已定稿** | PRD V2.1 §4.1 三组期望 id 集合，解唯一 |
| 章节划分粒度是否合理（14 章切分是否覆盖全部后台功能） | 产品决策 | PM 终审 |
| 打印样式实际效果 | 需浏览器 | 手工打印预览 |

> **脚本实现建议**（对齐仓库既有惯例）：`tests/verify_guide_content.py`，**仅用 Python 标准库**、只读、不改任何被检文件，输出 `[PASS]/[FAIL]`，退出码 0 = 全通过、1 = 有 FAIL —— 与 `tests/verify_android_build.py:1-20` 的既有风格一致。

---

## 8. 风险与注意点（合并 PRD 口径后）

| # | 风险 | 级别 | 证据 | 缓解 |
|---|---|---|---|---|
| R1 | **F5 后 `role === null`** ⇒ 指南页内容降级为空 | **高** | `stores/auth.ts:71-79`；`setSession` 仅登录页调用 | 三级角色解析：store.role → JWT 载荷 role（`jwt-auth.guard.ts:17` 载荷带 role）→ null（仅公共章节 + 提示重登）。**建议同时另立 P1 修复会话恢复**（见 R2） |
| R2 | **F5 后整条菜单清空 + 受保护路由内容区空白**（既有缺陷，非本次引入，但会被指南页放大感知） | 中 | `AppShell.tsx:22-23`；`AuthGuard.tsx:24-26`；`router/meta.ts:16` | 指南路由**不设 `requiredRole`** ⇒ F5 后 `role===null` 时该菜单项**仍显示**、路由**仍可进**（PRD V2.1 R1 的核心目的）。**根因修复见 §12.1（#67，改 `stores/auth.ts` 一处）** |
| R3 | **两种角色语义混用** ⇒ ADMIN 看到销售专属措辞 / SALES 看不到公共章节 | **高** | §2 代码事实 | 两套语义分函数隔离：`isRoleVisible`（精确，`model.ts`）vs `roleAllows`（超集，`AuthGuard`/菜单）；C2 + C4 机器校验 |
| R4 | **`relatedPages` 指向当前角色无权页面** ⇒ 点击被 `AuthGuard` 静默打回 `/` | 中 | `AuthGuard.tsx:24-26`；§6.3 | **C4 升级为「存在性 + 全体角色可达」机器校验** |
| R5 | **水平菜单溢出**：现有 12 项，加第 13 项后 antd 水平菜单可能把溢出项收进「…」 | 中 | `AppShell.tsx:49-56`（`mode="horizontal"`）；`meta.ts:14-34`（12 条） | `/guide` 在数组末尾 ⇒ 最右、溢出优先级最低；阶段二需实测 1280/1440 宽度。备选：若溢出严重，在顶栏「登出」旁加按钮（`AppShell.tsx:34-47`）—— **但 PRD 定稿「不改 AppShell」，故仅作备选记录** |
| R6 | **步骤文案引用不存在的按钮/字段** ⇒ 指南误导用户 | 中 | §5.3 对照表 | 内容编制阶段以 §5.3 为唯一事实源；C-check 无法覆盖，人工过一遍 |
| R7 | **文案与实现漂移**（如「回收需填原因码」实际可选） | 中 | `pages/tasks/index.tsx:74-76`（原因可选） | 以 §5.3 出处列为准；文案与页面同 PR |
| R8 | **敏感信息经 bundle 泄漏**：三角色文案全在前端产物里 | 低（当前） | 前端过滤本质非安全边界 | 指南内严禁口令/密钥/明文手机号样本/未公开话术；C7 正则兜底 |
| R9 | **未开放能力被误写入正文** | 中 | §3.1 六项逐条代码核实 | C6 关键词黑名单 + ADMIN 章白名单例外 |
| R10 | **`/returns`、`/calls`、`/thresholds`、`/users` 有后端接口但无前端页面** ⇒ C5「接口存在」会误判为已开放 | 中 | §3.1 | C6 须以「前端有无对应页面」为准，不能只看后端接口 |
| R11 | **移动端 / 窄屏**：顶栏已有角色 Tag + 数据范围 Tag + 账号 + 登出；指南页再加左侧目录会更挤 | 中 | `AppShell.tsx:34-47` | 指南页用 `xs={24} md={7}` 栅格（沿用 `pages/dashboard/index.tsx:75-117` 写法），窄屏目录自动落到正文上方/折叠 |
| R12 | **打印样式污染全局** | 低 | 全仓仅 `main.tsx:11` 一处 CSS import | 打印样式放**独立** `guide.print.css`，仅由指南页 import，Vite 原生支持，不改 `index.css` |
| R13 | **`relatedApis` 路径格式不一致** ⇒ C5 FAIL | 中 | 前端 api 层无前缀；后端拼接需含 `:id` | §7.3 给出格式约定 + 路径归一化规则；建议内容源只用静态路径 |
| R14 | 章节 `roles` 分布曾因 PRD 计数修订而变动 | **已关闭** | PRD V2.1 已定稿 14/13/10 且严格嵌套 | §4 已按 V2.1 更正，解唯一，C2 可逐 id 精确断言 |
| R15 | **admin 无 vitest 配置 / 无 jsdom** ⇒ 组件级测试跑不起来 | 低 | `apps/admin/package.json:37-38,41,47` | 本期以 Python 静态校验（`tests/verify_guide_content.py`）为准，不引入前端测试设施 |

---

## 9. 阶段一交接项与待确认（历史记录，已在 §12 收口）

### 9.1 交接项

| # | 交接项 | 责任方 | 状态 |
|---|---|---|---|
| H1 | 增量 PRD（KM-PRD-2026-003 / CH-14）已产出并并入本设计 | PM-2 | ✅ 已完成 |
| H2 | PRD 提问的 4 项代码核实（菜单生成机制 / 追加位置影响 / role 读取方式 / roleAllows 导入路径与签名） | 架构师 | ✅ 已完成（§1.4、§1.5） |
| H3 | PM「代码事实校正」的核实（meta.ts 的 requiredRole ≠ 写权限） | 架构师 | ✅ 已完成（§2） |
| H4 | 章节 `roles` 可见性分布 | **已完成**（PRD V2.1 §4.1） | ✅ 解唯一，见 §4.1 |
| H5 | 按 §5.3 对照表编制 14 章内容（步骤按钮名须逐字一致） | 内容编制（PM-2 + 架构师复核） | ⬜ 待 PRD 全文到位 |
| H6 | `tests/verify_guide_content.py` C1~C8 实现（判定逻辑见 §7.4） | QA | ⬜ 待本设计交付 |
| H7 | 落地后实测水平菜单在 1280/1440 宽度下的溢出表现（R5） | 工程师 / QA | ⬜ 待落地 |
| H8 | **建议单独立项**：F5 会话恢复修复（调用已有 `POST /auth/refresh`），修「刷新后菜单清空 / 内容区空白」 | 请主理人排期 | ⬜ 待排期 |

### 9.2 待产品确认（**均为 PRD 之外的新增技术问题，不重复已裁决项**）

| # | 问题 | 建议默认答案 |
|---|---|---|
| Q1 | ~~§4 求出 6 组可行的章节可见性分布，采用哪一组？~~ | **已关闭**：PRD V2.1 已定稿 ADMIN 14 / SUPERVISOR 13 / SALES 10，且 `SALES ⊆ SUPERVISOR ⊆ ADMIN` 严格嵌套成立，**解唯一** |
| Q2 | 顶部条「可见章节数」与左侧目录条目数是否必须相等？（PRD 验收第 41 条要求目录条目数 = 可见章节数 ⇒ **默认相等**，不做「可见但不在目录」的子章节） | 相等 |
| Q3 | `relatedApis` 是否必须写动态路径（`:id`）？动态路径会加大 C5 归一化复杂度 | **只写静态路径**，动态接口不进 `relatedApis` |
| Q4 | 「打开对应页面」按钮的行为：路由内跳转（`navigate`）还是新窗口？ | 路由内 `navigate`（保持单页体验，与既有 `AppShell.tsx:54` 一致） |
| Q5 | 打印时是否需要展开全部折叠卡片？（antd `Collapse` 默认折叠，打印需强制展开） | 打印时全部展开（CSS + `forceRender`/受控 `activeKey` 实现） |

---

## 附录 A：勘察命令与覆盖清单

| 目录 | 覆盖 | 说明 |
|---|---|---|
| `apps/admin/src/router/` | 3/3 全读 | `index.tsx`、`meta.ts`、`AuthGuard.tsx` |
| `apps/admin/src/components/` | 1/1 全读 | `AppShell.tsx`（布局唯一组件） |
| `apps/admin/src/stores/` | 1/1 全读 | `auth.ts` |
| `apps/admin/src/pages/` | 13/13 全读或读全头部+关键段 | login / dashboard / customers / pool / tasks / tags / communications / logs / performance×2 / templates×3 |
| `apps/admin/src/api/` | 11/11 读头部 + `client.ts`/`auth.ts` 全读 + **全量路径提取** | 确认信封与命名风格；为 C5 提供路径全集 |
| `apps/admin/src/`根级 | 全读 | `App.tsx`、`main.tsx`、`index.css`、`hooks/useWsEvent.ts` |
| `packages/shared/src/` | `enums/role.enum.ts`、`constants/permission.constant.ts`、`constants/defaults.constant.ts`(APP_CONTRACT 段)、`constants/variables.constant.ts`、`enums/tag.enum.ts`、`index.ts`、`index.browser.ts` | — |
| `apps/api/src/common/` | `guards/roles.guard.ts`、`decorators/roles.decorator.ts`、`guards/jwt-auth.guard.ts`、`decorators/public.decorator.ts` | — |
| `apps/api/src/modules/` | **14 个 controller 全量扫描**（`@Controller`/`@Get`/`@Post`/`@Put`/`@Delete`/`@RequireRoles`/`@Public`）；`auth/{auth.controller,auth.service}.ts`、`user/{user.controller,log.controller}.ts` | 为 C5 提供路径与角色门槛全集 |
| `apps/api/src/config/` | `app.config.ts`（globalPrefix）、`main.ts` | 确认 `/api/v1` 前缀来源 |
| `deploy/nginx/` | `nginx.conf`、`nginx.single.conf` | 确认 SPA 回落 |
| 构建配置 | `apps/admin/{package.json,vite.config.ts,tsconfig.json,tailwind.config.js,postcss.config.js,index.html}`、根 `package.json`/`turbo.json`/`.eslintrc.cjs`/`.prettierrc`/`tsconfig.base.json` | — |
| 反向核对 | `apps/admin/dist/assets/index-DSS6kyER.js`（已构建产物） | 确认线上产物与源码一致：store 初始化仍 `user:null, role:null`，localStorage 仅 2 个 token 键，`auth/refresh` 字符串不存在（印证 `refresh()` 从未被调用） |

**未采信为事实的项（标注为推断）**：
- 「F5 后 `/` 内容区空白」是由 `AuthGuard.tsx:24-26` + `router/meta.ts:16` + `stores/auth.ts:71-79` **推导**得出，未在浏览器实测（阶段二需 QA 复现确认）。
- 水平菜单溢出阈值（R5）未实测，阶段二按 1280/1440 复核。
- §4 的章节可见性矩阵已按 **PRD V2.1** 定稿（ADMIN 14 / SUPERVISOR 13 / SALES 10），**严格嵌套成立、解唯一**；C2 可逐 id 精确断言并加嵌套性断言。

## 附录 B：本次核查中对 PRD 口径的**确认**与**一处需注意的结构事实**

| PRD 口径 | 核实结论 |
|---|---|
| 菜单由 `ROUTE_META` 直接 map 生成 | ✅ 确认（`AppShell.tsx:21-24`） |
| 追加 `/guide` 到数组末尾即出现在菜单末位 | ✅ 确认（`map` 保序）；**不影响**既有 12 项顺序 |
| `requiredRole: ROLE.SALES` ⇒ 三角色菜单均可见 | ✅ 确认（`role.enum.ts:19-23`，三角色 superset 均含 SALES） |
| `role` 读取 = `useAuthStore((state) => state.role)` | ✅ 确认（`stores/auth.ts:33`；`Role \| null`） |
| `roleAllows` / `ROLE_PERMISSION_SUPERSET` 导入路径与签名 | ✅ 确认（`@keimai/shared` → `index.browser.ts` → `enums/role.enum.ts:32-34` / `:19-23`） |
| `meta.ts` 的 `requiredRole` ≠ 写操作权限 | ✅ 确认（§2 逐条实测表） |
| 章节可见性须用显式枚举、禁用超集推导 | ✅ 确认必要（§2 + §6.2 反例） |
| 目标计数可实现 | ✅ **可实现且解唯一**（PRD V2.1：ADMIN 14 / SUPERVISOR 13 / SALES 10）；`SALES ⊆ SUPERVISOR ⊆ ADMIN` **严格嵌套成立**，C-check **可**校验嵌套性（比计数更强） |

---

## 11. P0 #68 · WebSocket 握手失败修复规格（主理人实测确诊 · 2026-12-08）

> 本节由主理人独立实读代码 + **在生产容器内实测**得出，**不等架构师二次推导**。事实与改法均已验证。
>
> ⚠️ **本节结论已被 §12.2 修正（2026-12-08）**：架构师阶段二实测复现出**第二个独立缺陷 —— 客户端命名空间不匹配**（后端只向 `/km` 发事件，客户端连的是默认命名空间 `/`）。
> ⇒ **只修 nginx 会得到「握手 101 成功但一条事件都收不到」**。**#68 的权威规格以 §12.2 为准**（改动清单从 2 处扩为 **4 处**：多实例形态 `deploy/nginx/nginx.conf` + 客户端 `useWsEvent.ts`）。本节以下内容保留作为**路径错配**部分的实测依据。

### 11.1 实测证据（生产容器内真实探测）

在 `keimai-ws-1` 容器内探测两个路径：

```
GET http://127.0.0.1:3001/socket.io/?EIO=4&transport=polling
  → HTTP/1.1 200 OK
    Content-Type: text/plain; charset=UTF-8
    Access-Control-Allow-Origin: *
    Content-Length: 118
    cache-control: no-store          ← ★ 真正的 socket.io 握手响应

GET http://127.0.0.1:3001/ws/?EIO=4&transport=polling
  → HTTP/1.1 200 OK
    X-Powered-By: Express
    Content-Type: application/json     ← ★ 被当成普通 API 请求打进 NestJS，不是 socket.io
```

⇒ **socket.io 的真实 path 是 `/socket.io/`；`/ws/` 根本不是 socket.io 端点。**

生产侧表现（Playwright 真实浏览器控制台原文）：
```
WebSocket connection to 'wss://www.chlszkj.com/socket.io/?EIO=4&transport=websocket'
failed: Error during WebSocket handshake: Unexpected response code: 200
```
⇒ 生产实时事件推送（零轮询架构的事件驱动刷新）**完全失效**。

### 11.2 四处根因核对

| # | 位置 | 现状 | 是否需改 |
|:-:|---|---|:-:|
| 1 | 后端 `apps/api/src/modules/websocket/events.gateway.ts:15` | `@WebSocketGateway({ namespace: '/km', cors: { origin: '*' } })` | ❌ **不改**。namespace `/km` 是**命名空间**（握手建立后 join），**不改变 path**；path 仍是默认 `/socket.io/` |
| 2 | 客户端 `apps/admin/src/hooks/useWsEvent.ts:36-40` | `io(url, { auth: { token }, transports: ['websocket'] })`，未指定 path | ❌ **不改**。客户端默认 path 即 `/socket.io/`，与后端一致 |
| 3 | 宿主机 nginx `/www/server/panel/vhost/nginx/www.chlszkj.com.conf` | `location /ws/` | ✅ **必须改** → `/socket.io/` |
| 4 | 容器 nginx `deploy/nginx/nginx.single.conf:54-63` | `location /ws/` | ✅ **必须改** → `/socket.io/`（**仓库文件，必须提交，否则重建镜像回归**） |

⇒ **路径错配只有这 2 处 nginx**。（⚠️ 但**整体**错配不止于此 —— 另有**命名空间不匹配**的第二缺陷，见 **§12.2**；#68 权威规格以 §12.2 为准。）

### 11.3 改法

**容器 nginx（`deploy/nginx/nginx.single.conf`，进仓库）**
```nginx
        # WebSocket upgrade: passive event push, clients never poll.
        location /socket.io/ {
            proxy_pass http://keimai_ws;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_read_timeout 3600s;
            proxy_send_timeout 3600s;
        }
```

**宿主机 nginx（服务器上直接改，不进仓库）**
```nginx
    location /socket.io/ {
        proxy_pass http://127.0.0.1:8443;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
```

> 两处都补 `X-Forwarded-For`：socket.io 需从该头取客户端 IP，多级反代不透传会被拒或拿不到 IP。

### 11.4 验收标准（可判定）

| # | 场景 | 判定 |
|:-:|---|---|
| 1 | 真实浏览器登录后台 | **控制台无 `WebSocket handshake` 错误**；Network 面板可见 `/socket.io/?EIO=4&transport=websocket` 状态 **101 Switching Protocols** |
| 2 | 业务触发事件 | 另一浏览器登录同账号操作（如导入客户），当前浏览器**自动刷新**相关列表（验证事件确实推送到了，而非仅握手成功） |
| 3 | 容器内探测 | `GET http://127.0.0.1:3001/socket.io/?EIO=4&transport=polling` 返回 `Content-Type: text/plain` + `Access-Control-Allow-Origin: *` |
| 4 | 回归 | 重建镜像后 `/socket.io/` 路径仍正确（验证 `nginx.single.conf` 已进仓库） |

> QA 可直接复用 `tests/e2e/verify_f5_reload.js` 的 console error 收集逻辑。

---

## 12. 阶段二架构设计定稿（2026-12-08）

> 本章为**阶段二正式设计定稿**。三块产出严格分离：
> **§12.1 = #67 P0 会话恢复修复**（改既有缺陷）｜**§12.2 = #68 WebSocket 修复**（改既有缺陷）｜**§12.3 = 指南页**（新增功能）。
> 三者**文件不重叠、验收独立、互不依赖**，分三个 PR / 三个发版批次。

### 12.0.1 三个必答项的最终裁定（Q-A / Q-B / Q-C）

| 问 | 裁定 | 一句话理由 | 详见 |
|:-:|---|---|:-:|
| **Q-A** | **方案甲**（store 初始化**同步**解 JWT 载荷取 role） | `AuthGuard.tsx:24` 是**同步**渲染期判定；乙（守卫内 await）会把守卫从同步变异步、影响 12 页渲染时序；丙（放行到页内等）要 12 页各自处理 loading 态、影响面最大。**甲把恢复放在模块加载期（早于任何 React 渲染），`AuthGuard` 的同步语义天然被满足 ⇒ 零竞态、零 loading 态、12 页零改动** | §12.1.2 / §12.1.3 |
| **Q-B** | **B3**（本轮只做甲，refresh 拆独立任务） | 走 refresh 必须连带改 `api/client.ts`（`:48-70` 无 401 重试）并实现**单飞 + 重放排队**；且 `refresh()` 会**立即拉黑旧 access token**（`auth.service.ts:47-65`，access/refresh 共用 `tokenId`）⇒ refresh 瞬间在途并发请求全 401。甲已消除 99% 症状（用户场景是「刷新后台」，token 2h 内绝大多数未过期） | §12.1.6 |
| **Q-C** | **不做**（role 不持久化到 localStorage） | 甲已让 role 每次加载都被同步恢复 ⇒ 持久化**功能冗余**；且会 **stale**（管理员改了角色本地缓存不更新）⇒ **不持久化反而永远最新**；再多一个 localStorage 键 = 多一份隐私面 | §12.1.7 |

> **三者合起来的改动面：`apps/admin/src/stores/auth.ts` 一个文件，+25~40 行。后端零 diff。**
> **与指南页的关系**：#67 与指南页**完全解耦**（不共享文件）⇒ 指南页可与 #67 并行开发、并行验收（§12.1.9）。

### 12.0 阶段二总览与排期

| 批次 | 任务 | 性质 | 改动文件 | 后端 | 优先级 | 可并行 |
|---|---|---|---|---|---|---|
| **批 1** | **#67 会话恢复修复** | 修既有缺陷 | `apps/admin/src/stores/auth.ts`（**仅此 1 个文件**，B1 方案） | **零** | **P0** | — |
| **批 2** | **#68 WebSocket 路径修复** | 修既有缺陷 | `deploy/nginx/nginx.single.conf` + `deploy/nginx/nginx.conf`（仓库）<br>`apps/admin/src/hooks/useWsEvent.ts`（**1 行**，namespace 修正）<br>宿主机 nginx conf（不进仓库） | **零** | P0 | 与批 1 可并行 |
| **批 3** | **指南页** | 新增功能 | `apps/admin/src/pages/guide/**`（新增 10）<br>`apps/admin/src/router/meta.ts`（+2 行）<br>`apps/admin/src/router/index.tsx`（+2 行）<br>`tests/verify_guide_content.py`（QA） | **零** | P0 | 批 3 依赖批 1 结论（见 §12.3.6） |

> **为什么必须分批**：批 1/2 修的是「用户每次刷新后台整个后台空白」「生产实时推送完全失效」两个**已上线生产的功能性缺陷**；批 3 是新增功能。若混在一个 PR，缺陷修复的效果会被新功能的噪音掩盖，回归时无法定位是「修好了」还是「被绕过了」。
> **批 3 依赖批 1 的结论**（不是依赖批 1 的代码）：批 1 落地后 `role` 在应用启动时即已恢复，指南页的三级角色解析**第一级恒命中** ⇒ 指南页不再需要 JWT 兜底作为主路径（§12.3.7 给出结论）。

---

### 12.1 #67 P0 会话恢复修复 · 最终设计

#### 12.1.1 结论先行

**采纳「A 优先、B 兜底」的组合，且本轮只做 A（B 拆为独立任务 B3）。**

| 裁定项 | 结论 | 理由 |
|---|---|---|
| **裁定 1**：A 主 / B 兜 是否成立？ | ✅ **成立**，且 A 单独即可消除生产白屏 | A = 同步解 JWT 载荷，**零网络、零竞态、同步完成**；主理人已在生产用真实 token 实测解出 `role=ADMIN`（我本地以同构 token 复现，字段集一致：`account,aud,exp,iat,iss,role,sub,supervisorId,tokenId,type`） |
| **裁定 2**：A 的落点 | ✅ **`apps/admin/src/stores/auth.ts` 的模块级初始化** | 见 §12.1.3 |
| **裁定 3**：B 本轮做不做？ | ⏭️ **B3 —— 本轮不做**，拆独立任务 | 见 §12.1.6 |
| **裁定 4**：role 是否持久化到 localStorage？ | ❌ **不做** | 见 §12.1.7 |

#### 12.1.2 竞态分析（**最易实现错之处，逐层拆解**）

`AuthGuard.tsx:24` 是**同步**渲染期判定：

```
if (requiredRole !== undefined && (role === null || !roleAllows(role, requiredRole)))
  return <Navigate to="/" replace />;
```

| 竞态场景 | 若在 `AuthGuard` 内 `await` 会怎样 | A 方案（同步初始化）会怎样 |
|---|---|---|
| store 初始化是异步的（方案 B） | `AuthGuard` 首次渲染时 `role===null` ⇒ **直接打回 `/`**；必须让守卫「等」——但守卫是同步组件，要等就得把判定改成异步 ⇒ **要么守卫先渲染 loading（12 个页面全部要改）、要么先放行再在页内等（12 个页面各自要处理 loading 态）** | `useAuthStore` 的 `create()` 初始化在**模块加载时同步执行**，React 首次渲染前 store 已有 `role` ⇒ **`AuthGuard` 的同步语义天然被满足，零竞态** |
| A 路径下 token 已过期（`exp < now`） | — | 同步解出的 `role` 仍可用（载荷未加密）⇒ `AuthGuard` 判定正确、菜单正常 ⇒ **但 API 请求会 401**。这属于「token 过期」而非「role 丢失」，是 B 路径的职责域 ⇒ §12.1.6 |
| A 路径下 token 损坏/被篡改 | — | `JSON.parse` 失败 ⇒ 捕获后 `role` 保持 `null` ⇒ `AuthGuard` 打回 `/`（既有行为，符合预期） |
| 多组件同时触发 | — | **不存在**：A 是模块级同步初始化，**天然只执行一次**，无需并发防护 |

> **关键洞察**：`AuthGuard` 的同步语义与「异步会话恢复」在架构上**天然冲突**。A 方案把恢复动作放在**模块加载期**（早于任何 React 渲染），从根本上消除了这个冲突，而不是用 loading 态去掩盖它。

#### 12.1.3 A 路径的落点与实现边界

**落点：`apps/admin/src/stores/auth.ts` 的模块级初始化**（`create()` 的第一个参数内）。

当前代码结构（`stores/auth.ts:71-79`）：

```
const storedToken   = readStored(AUTH_TOKEN_KEY);
const storedRefresh = readStored(AUTH_REFRESH_KEY);

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: storedToken,
  refreshToken: storedRefresh,
  user: null,          // ← 问题所在
  role: null,          // ← 问题所在
  dataScope: storedToken === null ? null : DATA_SCOPE.SELF,
  ...
```

**设计（伪代码级描述，不含实现代码）**：

| 要素 | 设计 |
|---|---|
| 新增纯函数 | `readSessionFromToken(token: string \| null): { role: Role; account: string; id: number } \| null`<br>**放在 `stores/auth.ts` 内**（不外泄到 `api/`，因为它不是 API 契约）；导出以便单测 |
| 实现要点 | ① 取 JWT 第 2 段（`token.split('.')[1]`）；② **base64url → base64** 归一（`-`→`+`、`_`→`/`、补 `=` padding）；③ `JSON.parse`；④ 校验 `payload.role` ∈ `ROLE` 三个合法值（**必须校验，不能信任载荷**）；⑤ 校验 `payload.type === 'access'`（避免把 refresh token 当 access 用）；⑥ 任何异常 ⇒ 返回 `null` |
| base64url 归一 | `Buffer` 在浏览器不可用 ⇒ 用 `atob`；Node 侧单测用 `Buffer`。建议实现为一个**平台无关**的小函数（浏览器 `atob` / Node `Buffer` 二选一，按 `typeof` 分支），否则单测需 polyfill |
| 调用点 | `create()` 初始化时：`const session = readSessionFromToken(storedToken);` ⇒ `user: session?.user ?? null`、`role: session?.role ?? null`、`dataScope: session ? ROLE_DATA_SCOPE[session.role] : null` |
| **附带修正** | `dataScope` 当前初值是 `DATA_SCOPE.SELF`（`stores/auth.ts:79`）——**这是个既有 bug**：ADMIN 刷新后 `dataScope` 也是 `SELF`。A 路径顺带修正为 `ROLE_DATA_SCOPE[role]`，与 `setSession` 的行为一致（`stores/auth.ts:89`） |
| 显式不做 | ❌ 不调 `POST /auth/refresh`（本轮不做 B）<br>❌ 不改 `AuthGuard.tsx`<br>❌ 不改 `AppShell.tsx`<br>❌ 不改 `api/client.ts`<br>❌ 不改 `main.tsx` / `App.tsx` |

**⇒ 影响面：仅 `apps/admin/src/stores/auth.ts` 一个文件。既有 12 个页面零改动、零 loading 态、零行为差异（除修好缺陷本身）。**

#### 12.1.4 为什么 A 路径是正确的（对照 PRD §12.7.1「已登录但角色异常 ⇒ 沿用既有 `toRole` 降级」）

`stores/auth.ts:64-69` 已有 `toRole(value: string): Role` 把未知角色降级为 `SALES`。A 路径的 role 解析**应当复用同一套降级口径**，而不是自己再写一套。建议 `readSessionFromToken` 内部调用 `toRole()`，与 `setSession`（`stores/auth.ts:81`）保持一致 ⇒ **未知/非法 role 一律降级为 SALES，绝不因载荷异常而放大权限**。

> ⚠️ 这条与 PRD §12.7.1 的「沿用既有 `toRole` 降级」完全一致，**指南页的 JWT 兜底解析也必须用同一个 `toRole`**（§12.3.7）。

#### 12.1.5 失败降级

| 情形 | A 路径行为 | 是否需要额外处理 |
|---|---|---|
| 无 token（`localStorage` 无 `km_access_token`） | `readSessionFromToken(null)` ⇒ `null` ⇒ `role=null` ⇒ `AuthGuard` 首段 `accessToken===null` ⇒ 跳 `/login` | ❌ 既有逻辑，无需改 |
| token 格式错误（非 3 段） | `split('.')[1]` 为 `undefined` ⇒ 解析抛错 ⇒ 捕获 ⇒ `role=null` | ❌ 既有逻辑（打回 `/`） |
| token 签名无效但格式合法（被篡改） | ⚠️ **A 路径无法验签**（前端没有公钥）⇒ 会解出载荷并采用其 role | ⚠️ **安全说明**：这是**展示级** role，不是授权凭据。真正的授权在后端 `@RequireRoles` + `DataScopeInterceptor`。**篡改 localStorage 最多让前端菜单/页面显示错乱，无法获得任何数据或写权限** ⇒ 风险可接受，与「前端过滤不是安全边界」同一口径 |
| token 已过期（`exp < now`） | role 能解出（载荷未加密）⇒ 前端显示正常 ⇒ **API 请求 401** | 属 B 路径职责，见 §12.1.6 |
| `payload.role` 非法值 | `toRole()` 降级为 `SALES` | ❌ 无需额外处理 |
| `payload.type !== 'access'` | 视为无效 ⇒ `role=null`（防止 refresh token 被误用） | ❌ 无需额外处理 |

#### 12.1.6 B 路径（`POST /auth/refresh`）本轮不做 —— 拆为独立任务 B3

**为什么本轮不做（裁定 3 = B3）**：

| 理由 | 说明 |
|---|---|
| **B 会踩「token 轮换」陷阱** | 主理人实测事实 2：`auth.service.ts:47-65` 的 `refresh()` 会 `revoke(payload.tokenId)` **立即拉黑旧 access token**，而 `issue()` 签发时 access 与 refresh **共用同一 `tokenId`**（`auth.service.ts:85-92`）⇒ refresh 调用瞬间，**所有在途的并发请求都会 401** |
| **B 必须连带改 `api/client.ts`** | 主理人实读结论：`api/client.ts:40-46` 请求拦截器**每次都从 localStorage 读 token**（token 轮换后新请求自动用新 token ✅），但 `:48-70` 响应拦截器**无任何 401 自动重试**（`:65-66` 直接抛 `BizError`）⇒ B 要可靠工作，**必须**新增「401 → refresh → 重放原请求」拦截器 + **请求排队机制**（refresh 期间的在途请求需等待）⇒ **这是独立于 `stores/auth.ts` 的额外改动块** |
| **B 的改动面与风险显著高于 A** | A = 1 文件、纯同步、零竞态；B = 至少 2 文件（`stores/auth.ts` + `api/client.ts`）、含异步状态机与重放逻辑 |
| **A 已消除 99% 的用户可见症状** | 用户场景是「刷新后台」⇒ access token 2h 内（`JWT_ACCESS_TTL=2h`，`docker-compose.yml` ws-1 段）绝大多数场景 token **未过期** ⇒ A 生效 ⇒ 白屏与菜单清空消失 |
| **B 是独立能力，不是缺陷修复** | 「access token 过期后自动续期」本质是**长期会话体验优化**，与「F5 白屏」是两件事 |

**B3 独立任务定义（后续排期，不在本轮）**：

| 项 | 内容 |
|---|---|
| 目标 | access token 过期后自动续期，用户无感；消除「2h 后突然全站 401」 |
| 必改 | ① `api/client.ts`：401 → **单飞** refresh → 重放（**必须单飞**：并发 401 只能触发一次 refresh，其余排队等待）<br>② `stores/auth.ts`：暴露 `ensureFreshSession()` 供 client.ts 调用<br>③ 刷新失败（refresh 也过期，7d）⇒ 清 token 跳 `/login` |
| 前置 | 必须先有 A 路径（否则刷新后 store 里没有 role，B 恢复出来的会话仍不可用于前端渲染） |
| 验收 | ① 篡改 access token 为过期态 ⇒ 页面自动续期不跳登录<br>② 篡改 refresh token 为过期态 ⇒ 跳登录且清空 localStorage<br>③ 并发 10 个请求同时 401 ⇒ **只发 1 次 refresh**，10 个请求全部成功重放 |

#### 12.1.7 role 是否持久化到 localStorage？—— **不做**

**裁定 4：❌ 不做。** 理由：

| # | 理由 |
|:-:|---|
| 1 | **A 路径已让 role 每次加载都被同步恢复** ⇒ 持久化**功能上冗余**，只是把同一份数据写两遍 |
| 2 | **持久化会引入 stale 风险**：管理员在后台改了某人的角色，该人的 localStorage 里仍是旧 role ⇒ 直到下次登录才更新 ⇒ 与系统真实权限不一致。**不持久化反而永远是最新的**（每次从当前 token 读） |
| 3 | **增加 localStorage 键 = 增加隐私面**：role/user 落盘会被任何同域脚本读到；token 本来就落盘（不得已是既有事实），但**不必再扩大** |
| 4 | 与 PRD §12.8「内容版本独立、发版更新」的低运维取向一致 |

> ⚠️ **对指南页的直接影响**：指南页的三级角色解析（store → JWT → null）中，**第一级 store.role 在批 1 落地后恒命中**（因为 store 初始化即同步解出 role）⇒ 第二级 JWT 兜底**变成冗余**。但**仍建议保留**（见 §12.3.7）。

#### 12.1.8 #67 的文件清单与验收标准

**改动文件：仅 1 个**

| 文件 | 动作 | 行数量级 |
|---|---|---|
| `apps/admin/src/stores/auth.ts` | **修改** | **+25 ~ +40 行**（新增 `readSessionFromToken` 纯函数 + 初始化处接入 + `dataScope` 修正） |

**验收标准（可判定）**

| # | 场景 | 操作 | 判定 |
|:-:|---|---|---|
| 1 | **生产主症状消除** | 登录 → 任意页 → **F5** | 顶栏出现 `[ADMIN][ALL]` 标签；**菜单 12 项全部显示**（不只指南项）；**内容区不空白**；URL 保持在原路径 |
| 2 | 三角色 | 分别以 ADMIN / SUPERVISOR / SALES 登录 → F5 | 顶栏角色标签与数据范围标签正确；各角色菜单项集合与登录后一致 |
| 3 | **不回归既有功能** | 登录后走一遍 12 个页面主流程 | 页面渲染、数据加载、WS 刷新按钮行为**零变化**；`apps/api` **零 diff** |
| 4 | 未登录 | 清 token 后访问任意页 | 跳 `/login`（既有行为不变） |
| 5 | 损坏 token | 手工把 `km_access_token` 改成 `garbage` → F5 | **不白屏、不抛未捕获异常**；跳 `/login` 或打回 `/`（既有降级路径） |
| 6 | 未知角色 | 构造 `role: "GHOST"` 的 token | 顶栏显示 `SALES`（`toRole` 降级），**不显示未知角色**、不抛错 |
| 7 | 单元测试 | `readSessionFromToken` 单测 | 覆盖：合法 token / 非法 role / 非 3 段 / base64url 含 `-` `_` / `type!=='access'` 五类 |

#### 12.1.9 #67 与指南页的依赖关系

| 关系 | 说明 |
|---|---|
| **代码依赖** | ❌ 无。指南页**不 import** `stores/auth.ts` 的新函数，也不依赖 #67 落地才能编译 |
| **行为依赖** | ⚠️ 有。#67 落地前，指南页靠自己的 JWT 兜底可用；#67 落地后靠 store 第一级即可。**两条路径都成立** ⇒ 指南页**可与 #67 并行开发** |
| **验收依赖** | ❌ 无。指南页验收 #52/#53 自带「刷新后进入」场景，且指南页有独立 JWT 兜底 ⇒ 不等 #67 也能验收 |
| **排期建议** | 批 1 与批 3 **可并行**；但**批 1 先发**（P0 缺陷优先） |

---

### 12.2 #68 WebSocket 路径修复 · 最终设计（**修正主理人 §11 的「前后端零改动」结论**）

> ⚠️ **重要修正**：主理人 §11.2 判定「真正的错配只有 2 处 nginx；前后端代码零改动」。
> **实测证明该结论不完整** —— 存在**第二个独立缺陷**：客户端连接的**命名空间**与后端网关的**命名空间**不一致。
> **只修 nginx 会得到「握手 101 成功但一条事件都收不到」**，比现在的握手失败更难排查。

#### 12.2.1 第二个缺陷的实测证据（**架构师本地复现，非推断**）

##### 决定性证据：直接复刻 NestJS 的注入链 + **使用真实的 `@nestjs/platform-socket.io` IoAdapter**

先读 NestJS 源码确认「`@WebSocketServer()` 到底注入什么」：

| # | 位置 | 事实 |
|:-:|---|---|
| 1 | `@nestjs/websockets/socket-server-provider.js` `createSocketServer()` | `const { namespace, server, ...partialOptions } = options;` ⇒ 先 `adapter.create(port, partialOptions)` 建**根 Server**；`if (!namespace) return ...` ⇒ **有 namespace 时走 `decorateWithNamespace`** |
| 2 | 同文件 `decorateWithNamespace()` → `getServerOfNamespace()` | `adapter.create(port, { ...options, namespace: validateNamespace(options.namespace), server })` ⇒ **把根 Server 作为 `server` 传进去** |
| 3 | `@nestjs/platform-socket.io/adapters/io-adapter.js:16-23` `create()` | `const { namespace, server, ...opt } = options;` → `return server && isFunction(server.of) ? server.of(namespace) : ...` ⇒ **返回 `server.of('/km')` = Namespace 对象** |
| 4 | `@nestjs/websockets/web-sockets-controller.js:44,120-122` | `this.assignServerToProperties(instance, observableServer.server)` ⇒ **`@WebSocketServer()` 拿到的就是那个 Namespace 对象** |

⇒ **`events.gateway.ts:37` 的 `this.server?.emit(...)` 是在 `/km` 这个 Namespace 上广播**，只对加入 `/km` 的客户端生效。

**实测（真实 IoAdapter，非模拟）**：

```js
// 复刻 NestJS 的注入链，用真实的 @nestjs/platform-socket.io
const ioServer       = adapter.create(0, partialOptions);                    // 根 Server
const injectedServer = adapter.create(0, { namespace:'/km', server: ioServer }); // Namespace
```
```
injected ctor = Namespace | nsp = /km
root ctor     = Server     | injected===root ? false

--- client A: io(base)  [CURRENT apps/admin code, default namespace] ---
[A-default] connected
[A-default] received = false
--- client B: io(base + "/km")  [PROPOSED FIX] ---
[server] client joined namespace: /km
[B-ns-km] connected
[server] gateway emits km:event via this.server.emit()
[B-ns-km] RECEIVED km:event {"hello":"from-gateway"}
[B-ns-km] received = true

VERDICT:
  current client (default ns "/") receives gateway events? false
  fixed client   (namespace "/km") receives gateway events? true
=> CONFIRMED against REAL NestJS IoAdapter: namespace mismatch is a REAL second bug.
   Fixing ONLY nginx yields: handshake 101 OK, but ZERO events delivered.
```

> **测试方法说明**：第一次写这个测试时踩了两个坑并已修正 ——（a）先 `emit` 后 `connect` 导致时序假阴性；（b）用 `server.of('/km')` 模拟而非真实 IoAdapter。**上表是修正后、用真实 `@nestjs/platform-socket.io@10.4.22` + `socket.io@4.8.x` + `socket.io-client@4.8.4` 跑出的结果。**

**另有一组独立复现**（纯 socket.io，不依赖 NestJS）：`server.of('/km')` 发事件，客户端 `io(base)` 收不到、`io(base + '/km')` 收得到 —— 结论一致。

##### 客户端为何连到默认命名空间（代码级）

| # | 位置 | 事实 |
|:-:|---|---|
| 1 | 客户端 `apps/admin/src/hooks/useWsEvent.ts:36-42` | `io(url, { auth, transports:['websocket'], autoConnect:true })` —— **未指定命名空间** ⇒ 连默认命名空间 `/` |
| 2 | `socket.io-client/build/cjs/url.js` | 命名空间由**URL 的 path 段**决定（`obj.path`）；`opts.path` 只参与构造 cache id |
| 3 | `socket.io-client/build/cjs/index.js:27` | `const parsed = url(uri, opts.path \|\| "/socket.io");` ⇒ `opts.path` 是 **engine.io 传输路径**（默认 `/socket.io`），**与命名空间无关** |
| 4 | `socket.io-client/build/cjs/index.js:46` | `io.socket(parsed.path, opts)` ⇒ `parsed.path` 即命名空间 |

**⇒ 客户端 `io(window.location.origin)` ⇒ 命名空间 `/`；后端广播在 `/km` ⇒ 收不到任何事件。**

##### 结论

> **只修 nginx（两处）⇒ 握手 101 成功、控制台无错，但生产实时推送依然完全失效**（零事件到达）。
> 这是比「握手失败」更隐蔽的故障形态：用户看不到任何报错，只会发现「列表不自动刷新了」。
> **必须同时改客户端 URL 追加 `/km`。**

#### 12.2.2 三处根因与改法（**含主理人 §11 的两处 nginx + 本次新增的客户端一处**）

| # | 位置 | 现状 | 改法 | 是否改 |
|:-:|---|---|---|:-:|
| 1 | 宿主机 nginx `/www/server/panel/vhost/nginx/www.chlszkj.com.conf` | `location /ws/` | → `location /socket.io/` + 补 `X-Forwarded-For` | ✅ **必须改**（服务器上直接改，不进仓库） |
| 2 | 容器 nginx `deploy/nginx/nginx.single.conf:54-63` | `location /ws/` | → `location /socket.io/` + 补 `X-Forwarded-For` | ✅ **必须改**（**仓库文件，必须提交**，否则重建镜像回归） |
| 3 | 容器 nginx `deploy/nginx/nginx.conf:61`（多实例形态） | `location /ws/` | → `location /socket.io/` + 补 `X-Forwarded-For` | ✅ **必须改**（第二期切回时用；不进本批发版也要提交） |
| 4 | **客户端 `apps/admin/src/hooks/useWsEvent.ts:36-38`** | `io(url, {...})` ⇒ 默认命名空间 `/` | **URL 追加 `/km`** ⇒ `io(`${url}/km`, {...})` | ✅ **必须改**（**本次新增**） |
| 5 | 后端 `events.gateway.ts:15` | `namespace: '/km'` | **不改** | ❌ |
| 6 | 后端 `apps/api/**` 其余 | — | **零改动** | ❌ |

**客户端改法（1 行，含 URL 拼接的边界处理）**：

| 项 | 设计 |
|---|---|
| 改法 | `const url = (import.meta.env.VITE_WS_URL as string \| undefined) ?? window.location.origin;` ⇒ **追加命名空间段**：`${url.replace(/\/$/, '')}/km` |
| **边界 1**：`VITE_WS_URL` 可能已含 `/km` | ⚠️ 若运维在 `.env` 里把 `VITE_WS_URL` 配成了 `https://www.chlszkj.com/km`，再追加会变成 `/km/km` ⇒ **必须做幂等处理**：若 `url` 已以 `/km` 结尾则不重复追加 |
| **边界 2**：`VITE_WS_URL` 带尾斜杠 | 用 `replace(/\/$/, '')` 去掉尾斜杠再拼 |
| **边界 3**：`VITE_WS_URL` 未配置 | 回落 `window.location.origin`（生产现状），拼成 `https://www.chlszkj.com/km` ⇒ 正确 |
| **边界 4**：`url` 本身带路径（如 `https://h/keimai`） | socket.io-client 从 URL path 段取命名空间 ⇒ `https://h/keimai/km` 的命名空间是 `/keimai/km` ⇒ **不匹配**。⇒ 约定：`VITE_WS_URL` **只填 scheme+host[:port]，不含路径**；并在代码注释中写明 |
| 是否改 `opts.path` | ❌ **不改**。`opts.path` 是 engine.io 传输路径（默认 `/socket.io`），与后端一致（主理人生产实测 `GET :3001/socket.io/?EIO=4` 返回真握手响应） |

##### 主理人提问：「`/ws/` 是否还有别的用途？改 location 还是另加？」—— 实读结论

| 检查 | 结论 |
|---|---|
| 全仓代码中有无 `/ws/` 的**调用方**（前端 `io()` / 后端路由 / 任何 HTTP 客户端） | ❌ **零命中**。Grep `apps/` + `packages/` 全部 `'/ws`、`"/ws`、`/ws/events` ⇒ **无任何代码请求 `/ws/`** |
| 客户端实际连的路径 | `useWsEvent.ts:37-38` ⇒ `io(VITE_WS_URL ?? window.location.origin, {...})`，**未指定 path** ⇒ 引擎路径 = 默认 `/socket.io` ⇒ **客户端从不请求 `/ws/`** |
| `/ws/` 在两处 nginx 中的作用 | **纯死路径**：请求 `/ws/` 会落到 `location /`（`try_files` ⇒ SPA 回 `index.html`，或打进 NestJS 变成普通 API 响应 —— 与主理人生产探测到的 `X-Powered-By: Express` + `application/json` 完全吻合） |
| 结论 | ⇒ **`/ws/` 无任何消费者，可直接改名为 `/socket.io/`，无需保留旧段** |

> 顺带记录：`docs/技术文档.md:566` 与 `docs/技术文档_增量V2.1.md:1426` 写的 WS 端点是 `/ws/events` —— **该设计与实现不符**（实现从未暴露过 `/ws/events`），属文档口径问题，**不在本轮修**（避免扩大范围），但建议后续订正。

##### 改法二选一 → **建议「改」而非「另加」**

| 方案 | 评价 |
|---|---|
| **改**：`location /ws/` → `location /socket.io/` | ✅ **推荐**。`/ws/` 无消费者，改名后不留死配置；两处 nginx（宿主机 + 容器）口径统一 |
| **另加**：保留 `/ws/` 再加 `/socket.io/` | ❌ 不推荐。留下一个永不命中、且会误导后人以为「WS 走 /ws/」的死路径 |

> ⚠️ **注意两处 nginx 必须同步**：宿主机 nginx 是**唯一出网口**，容器 nginx 是它的上游。**只改宿主机不改容器 ⇒ 请求 `/socket.io/` 会打到容器的 `location /`（SPA 回 `index.html`，仍返回 200）⇒ 故障现象与现在完全一样。**

#### 12.2.3 ⚠️ **两处**实质错配的完整证据链（**主理人裁决口径**）

> **口径修订**：主理人复核后判定，原先的第 ④ 点（`VITE_WS_URL` 未注入 ⇒ url 为 origin 根路径）**不是独立缺陷** —— 同源部署下 `window.location.origin` 本就是正确来源，它只是让 ①② 的现象显现出来。
> ⇒ 准确表述是**两处实质错配**：**① 命名空间** 与 **② nginx 缺 socket.io 代理**。
> （`opts.namespace` 不被支持、**服务端只监听 `/socket.io/`** 两条实测事实已并入下方 ①② 与 §12.2.2。）

| # | 环节 | 实测/实读结果 | 出处 |
|:-:|---|---|---|
| ① | **服务端命名空间** | `@WebSocketGateway({ namespace: '/km', cors: { origin: '*' } })` ⇒ 事件只广播给 `/km` 客户端 | `apps/api/src/modules/websocket/events.gateway.ts:15` |
| ② | **客户端连接** | `io(url, { auth, transports:['websocket'], autoConnect:true })` —— **未指定 `namespace`、未指定 `path`** ⇒ 连**默认命名空间 `/`** | `apps/admin/src/hooks/useWsEvent.ts:36-42` |
| ③ | **生产产物佐证** | `apps/admin/dist/assets/index-DSS6kyER.js` 中 `"/km"` 出现 **0 次** ⇒ **客户端从未请求 `/km`** | 架构师 + PM 双重复核 |
| ④ | **URL 来源（**非独立缺陷**，仅让 ①② 显现） | `.env`/`.env.example` 中 `VITE_` 计数 **0**；`Dockerfile` 中 `VITE_` ARG 计数 **0** ⇒ `url = window.location.origin`。**同源部署下这就是正确来源**，本身不是错配 | 架构师 + PM 双重复核 |
| ⑤ | **代理路径（错配②）** | socket.io 默认 engine path = `/socket.io/` ⇒ 实际请求 `https://<域名>/socket.io/`。而 `nginx.single.conf` 的 location 仅 3 个：`/api/`、`/ws/`、`/` ⇒ **无 `/socket.io/`** ⇒ 落到 `location /` 的 `try_files … /index.html`（**返回 HTML 而非 WS 升级**） | `deploy/nginx/nginx.single.conf:43-68` |

**⇒ 客户端与服务端在「命名空间」（错配①）与「nginx 代理」（错配②）两处错位。**

> **客户端 URL 语义推导**（`url = 'https://www.chlszkj.com'`）：
> - engine path = `/socket.io`（`opts.path` 默认，`socket.io-client/build/cjs/manager.js:59`）
> - namespace = `/`（URL 的 path 段为空，`build/cjs/url.js` + `index.js:27,46`）
> - 实际请求 = `https://www.chlszkj.com/socket.io/?EIO=4&transport=websocket` —— **与主理人生产实测的报错 URL 完全一致** ✓
>
> **★ socket.io-client 4.8.4 实测：不支持 `opts.namespace`**（`lookup()` 只从 `parsed.path` 取命名空间，`opts.namespace` 被静默忽略）⇒ 客户端**唯一**正确写法是 **`io(origin + '/km')`**；写成 `{namespace:'/km'}` 会连到 `/` 且**无任何报错**。
> **★ 后端实测：只监听 `/socket.io/`**（`GET /?EIO=4` ⇒ **404**）⇒ nginx 的 `proxy_pass` **必须不带尾斜号**（带尾斜号会剥掉 `/socket.io/` 前缀 ⇒ 后端收到 `/` ⇒ 404 ⇒ 「握手通了但 404」）。

#### 12.2.3.1 ⚠️ **#68 的影响面比「事件推送」更大**（PM 发现，架构师复核成立）

| 事实 | 出处 |
|---|---|
| 全局 `refetchOnWindowFocus: false` | `apps/admin/src/main.tsx:16` |
| `apps/admin/src/` 下 `setInterval` / `refetchInterval` / `setTimeout` **零命中**（架构师 + PM 双重复核） | Grep 全目录 |
| ⇒ **切走标签页再回来不会自动重取；全站没有任何其它自动刷新路径** | 推论 |
| ⇒ **WS 是全站数据新鲜度的唯一来源** | 推论 |

**⇒ #68 不只是「实时推送功能坏了」，而是「全站 12 个页面的数据只能靠用户手动 F5 才新鲜」。** 建议主理人按此影响面排优先级。

#### 12.2.4 ⚠️ 顺带发现：WS **无连接鉴权**（不在本批修，但需记录）

| 事实 | 出处 |
|---|---|
| 网关**未实现 `handleConnection`**，也未校验 `client.handshake.auth.token` | `apps/api/src/modules/websocket/events.gateway.ts` 全文（Grep `handleConnection` / `verifyClient` / `WsException` **零命中**） |
| 客户端**确实在发** `auth: { token }` | `apps/admin/src/hooks/useWsEvent.ts:39` ⇒ 但服务端**没人读它** |

⇒ **当前任何能访问该端点的人都能连上并收到事件**。事件内容是「某类业务动作发生了」的信号（不含客户数据/手机号），风险等级**低-中**；但这是**独立的鉴权缺失**，建议**单独立项**（挂 #68 之后），**不在本批混入**（会扩大 #68 的回归面）。

#### 12.2.5 #68 的文件清单与验收标准

**改动文件：3 个进仓库 + 1 个服务器上直接改**

| 文件 | 动作 | 行数量级 |
|---|---|---|
| `deploy/nginx/nginx.single.conf` | **修改** | **~6 行**（`location /ws/` → `/socket.io/`，补 `X-Forwarded-For`） |
| `deploy/nginx/nginx.conf` | **修改** | **~6 行**（同上，多实例形态） |
| `apps/admin/src/hooks/useWsEvent.ts` | **修改** | **~4 行**（URL 追加命名空间 + 幂等处理） |
| 宿主机 `/www/server/panel/vhost/nginx/www.chlszkj.com.conf` | **修改**（不进仓库） | ~8 行 |

**验收标准（可判定）**

| # | 场景 | 判定 |
|:-:|---|---|
| 1 | 握手 | 真实浏览器登录 → Network 面板 `/socket.io/?EIO=4&transport=websocket` 状态 **101 Switching Protocols**；控制台**无** handshake 错误 |
| 2 | **命名空间（新增，最关键）** | DevTools → WS 面板 → Messages：应出现 **`40{...}`**（socket.io **CONNECT** 帧）且其 `nsp` 字段为 **`/km`** ⇒ 证明加入的是 `/km` 而非 `/` |
| 3 | **事件真的到达（区分「握手成功」与「能收事件」）** | 浏览器 A 登录后触发业务动作（如导入客户）⇒ 浏览器 B **自动刷新**对应列表（WS 事件驱动）。**只看握手成功不算通过** |
| 4 | 容器探测 | `GET http://127.0.0.1:3001/socket.io/?EIO=4&transport=polling` ⇒ `Content-Type: text/plain` + `Access-Control-Allow-Origin: *` |
| 5 | 幂等边界 | `.env` 配 `VITE_WS_URL=https://www.chlszkj.com/km` ⇒ 实际请求仍为 `/socket.io/?...` 且命名空间为 `/km`（**不得出现 `/km/km`**） |
| 6 | 回归 | 重建 admin 镜像后 WS 仍连通（验证 `nginx.single.conf` 已进仓库） |
| 7 | **控制台无错**（主理人指定） | Playwright 真实浏览器登录后台 ⇒ console **无** `WebSocket handshake` / `Unexpected response code` 错误。可直接复用 `tests/e2e/verify_f5_reload.js:26-28` 的 console error 收集逻辑（该脚本已在收集 `m.type()==='error'`） |

> **验收 2 与 3 是本批的「真通过」判据**。只验 1（101）会漏掉命名空间不匹配——这正是主理人 §11 的盲区。
> **验收 7 必须做**：命名空间不匹配时**控制台不会有任何报错**（握手是成功的），所以「无 console 错误」**不能**替代验收 2/3。

---

### 12.3 指南页 · 最终设计定稿

#### 12.3.1 `requiredRole` 最终结论：**不设**（与 PRD V2.1 R1 一致）

| 判据 | 结论 |
|---|---|
| PRD V2.1 R1 | `{ path: '/guide', title: '操作指南' }` —— **不写 `requiredRole`** |
| 主理人提问的取舍 | 「若 P0 修复与指南页同批上线用 `ROLE.SALES`；若分批上线用 `undefined`」 |
| **本设计的最终裁定** | **不设 `requiredRole`**（等价于 `undefined`） |

**理由（三条，按权重排序）**：

| # | 理由 |
|:-:|---|
| 1 | **与 PRD V2.1 R1 一致** —— 产品已裁决；主理人已复核并采纳。设计不违背已裁决项 |
| 2 | **分批上线的事实使「同批」不成立**：排期已定为批 1（#67）→ 批 2（#68）→ 批 3（指南页）⇒ 指南页上线时 #67 **已先落地**。但**即使 #67 已落地**，把 `requiredRole` 设为 `ROLE.SALES` 仍会引入一个**不必要的耦合**：一旦将来 #67 的实现被回滚或部分失效，`/guide` 会随其它 `requiredRole` 页面一起不可达 ⇒ **指南页这个「说明书」不该依赖任何角色门槛才能打开** |
| 3 | **`requiredRole: undefined` 的语义恰好是 PRD 想要的**：「登录即可进」（§12.5.1「权限门槛 = 不设 `requiredRole` ⇒ 登录即可进，三角色菜单恒可见，且 F5 后仍可见可达」）⇒ 代码即口径，无二义性 |

**⇒ 一致性保障方式（三重）**：

| # | 保障 | 实现 |
|:-:|---|---|
| 1 | **代码注释** | `apps/admin/src/router/meta.ts` 该条目上写明**为何不设门槛**（防止后人「补齐」成 `ROLE.SALES` 而悄悄回退）——主理人明确要求 |
| 2 | **静态校验 C8**（PM V2.2 定稿编号） | 断言 `ROUTE_META` 中 `path === '/guide'` 的条目 **不存在 `requiredRole` 字段**（不是断言等于 `undefined`，而是**断言该键不存在**）+ 断言它是数组**最后一条** |
| 3 | **文档口径统一** | PRD 附录 C 的 C8 行原文「`ROUTE_META` 中指南条目 `requiredRole` = `ROLE.SALES`」**与 R1 冲突**，已回 PM 修正（见 §12.6.1 Q1） |

#### 12.3.2 组件形态定稿

| 区域 | 组件 | 参数要点 | 依据 |
|---|---|---|---|
| 页面外壳 | `<Space direction="vertical" size="middle" style={{width:'100%'}}>` | 与既有 13 个页面同款 | `pages/dashboard/index.tsx:68` 等 4 处 |
| 顶部条 | `<Card>` + `<Title level={4}>` + `<Space>` 内两个 `<Tag>` | 角色 Tag `color="blue"`、数据范围 Tag `color="gold"` —— **与顶栏 `AppShell.tsx:35-36` 完全同色**，避免视觉割裂 | `AppShell.tsx:35-36` |
| 顶部条 | 可见章节数 | `<Text type="secondary">可见章节 N</Text>` | PRD §12.5.2 |
| 左侧目录 | `<Anchor items={...}>` | `items` 由 `buildToc()` 生成；`href` = `#<chapter.id>` | antd 5.29.3 自带（`node_modules/antd/es/anchor`），零新增依赖 |
| 右侧章节 | `<Row gutter={[12,12]}>` + `<Col xs={24} md={17}>` / `<Col xs={24} md={7}>` | 沿用 `pages/dashboard/index.tsx:75-117` 的响应式写法 | 既有惯例 |
| 章节卡片 | `<Card title={章节号 + 标题}>` + `extra` 放「打开对应页面」`<Button size="small">` | 按钮**只在 `relatedPages` 过滤后非空时渲染** | PRD §12.5.2 |
| 章节折叠 | `<Collapse items={[{key, label, children}]}>` | **首章默认展开**：`defaultActiveKey={[首个可见章节 id]}`；**展开态不持久化**（PRD 明示） | PRD §12.5.2 |
| 三段内容 | `what` → `<Paragraph>`；`how` → `<Steps direction="vertical" size="small" items={...}>`；`caution` → `<Alert type="warning" showIcon>` | **统一 `type="warning"`** —— 内容模型 `items: readonly string[]` **不含逐条 level**（PRD §12.5.2 只要求「易错点与权限提示」，未规定严重度）⇒ 渲染层不猜 level；若将来要分级，需先给内容模型加 `level` 字段（**改内容源 ⇒ 必须重跑 C1~C8**） | antd 自带；`Alert` 用法见 `pages/templates-custody/index.tsx:132-136`（客户资料页自 V2.1 起不再使用 Alert） |
| 打印 | `window.print()` + **独立** `guide.print.css` | P1-14，**本轮 P0 可延后**；CSS 独立文件不污染全局 | §12.3.5 备注 |

> **窄屏**（PRD Q5）：`md` 以下 `Col xs={24}` ⇒ 目录自动落到正文上方；PRD 要求「目录折叠为顶部一行锚点条、**目录不隐藏**」⇒ 用 `<Anchor>` 的 `targetOffset` 或直接横向滚动容器实现，**不隐藏目录**。

#### 12.3.3 数据结构定稿（吸收 PRD 附录 D/E）

> ⚠️ **本小节的接口块是阶段一草案，已作废** —— 下方 `GuideBlock` 用的是「块内分字段」模型
> （`paragraphs` / `steps` / `cautions` + `GuideStep` / `GuideCaution` / `GuideImage`）。
> **阶段三内容源已实际产出并逐字校验通过**，用的是**统一 `items` 数组**模型。
> **现行唯一契约 = §12.6.3「引擎师-3 需实现的 `types.ts` 契约」** ⇒ engineer-3 请照那一节实现。

```ts
import type { Role } from '@keimai/shared';

/** 三段式块类型（PRD §12.6.2）。 */
export type GuideBlockKind = 'what' | 'how' | 'caution';

export interface GuideBlock {
  readonly kind: GuideBlockKind;
  /** 块级可见角色（PRD R2：章节级 + 块级两级）。 */
  readonly roles: readonly Role[];
  /** what 段：说明段落。 */
  readonly paragraphs?: readonly string[];
  /** how 段：编号步骤（渲染为 antd Steps items）。 */
  readonly steps?: readonly string[];
  /** caution 段：注意事项（渲染为 antd Alert）。 */
  readonly cautions?: readonly GuideCaution[];
}

export interface GuideCaution {
  readonly text: string;
  readonly level?: 'info' | 'warning' | 'danger';
}

export interface GuideChapter {
  /** `g0`~`g13`，连续唯一（C1）。 */
  readonly id: string;
  readonly title: string;
  /** 章节级可见角色（C1/C5）。 */
  readonly roles: readonly Role[];
  /** 恰含 what/how/caution 各 1（C2）。 */
  readonly blocks: readonly GuideBlock[];
  /** 真实路由，必须存在于 ROUTE_META（C3）。 */
  readonly relatedPages: readonly string[];
  /** 真实接口，不含 /api/v1 前缀（C4）。 */
  readonly relatedApis: readonly string[];
  readonly image?: GuideImage;
  readonly updatedAt: string;
}

export interface GuideImage {
  readonly src: string;
  readonly alt: string;
  /** 本期仅占位，不渲染真实图片（P1-16）。 */
  readonly placeholder: boolean;
}

export interface GuideDocument {
  /** 独立内容版本，不绑定 APP_CONTRACT.VERSION（PRD Q-40 / R5）。 */
  readonly contentVersion: string;
  readonly updatedAt: string;
  readonly chapters: readonly GuideChapter[];
}
```

**与 PRD 附录 E 的落位对应**：附录 E 每行 = 一个**小节**（`gN-sM`，共 **26 行**）⇒ **落成「章节 → 块」的二级结构**：每个小节落成 **1 个 `how` 块 + 1 个 `caution` 块**（两者带**同一个 `sectionId`**），另加 **1 个章级 `what` 块**（承载「对应页面 + 对应接口清单」）⇒ **每章块数 = 1 + 2 × 小节数**（`g2` 4 小节 ⇒ 9 块；14 章合计 **66 块**）。

> ⚠️ **本节原写「小节 id 不进运行时模型」—— 该裁决已被阶段三事实取代**（见 §12.6.3d D5）：现行契约 §12.6.3 **已声明 `sectionId`**（§12.3.3 接口块本身已作废），内容源亦实际携带该字段 ⇒ **小节 id 已在运行时模型内**，且 PRD §12.13 C1 明文要求校验其格式与唯一性 ⇒ **C1 已补上该校验**。

**PRD 附录 D（E1~E5）的落位**：

| 事实 | 落在哪章的哪段 | 依据 |
|---|---|---|
| E1 公共模板不可删（`40921`/`40922`） | `g9` 的 `caution` | `template.service.ts:228-229` 注释「PUBLIC / 系统默认行禁止删除（40921 / 40922）」 |
| E2 导入按钮可见但 403 | `g2` 的 `caution` | `customers/index.tsx:274-285`（`extra` 无角色判断）vs `customer.controller.ts:44-45`（`@RequireRoles(ADMIN,SUPERVISOR)`） |
| E3 抢领接口对所有登录角色开放 | `g3` 的 `caution` | `customer.controller.ts:57-64`（无 `@RequireRoles`） |
| E4 移除标签实例仅 ADMIN | `g5` 的 `caution` | `tags/index.tsx:52`（`canWrite = roleAllows(role, ROLE.ADMIN)`） |
| E5 登录无连续失败锁定 | `g0` 的 `caution` | 全仓无锁定实现；`RATE_LIMITED` 仅出现在 `biz-exception.filter.ts:31` 的状态映射 |

##### ⚠️ `g1` 的「刷新机制」文案 —— **不写会变的实现细节**（PM 裁决 · 架构师复核成立）

| 项 | 说明 |
|---|---|
| **问题** | PRD 附录 E 的 `g1-s1` 注意事项原文写「数据由 WS 事件驱动刷新，**页面无手动刷新按钮**」—— 该表述在当前实现下**不成立**（WS 三重错位，见 §12.2.3）⇒ 用户照做会得到「数据不动」的失望体验 |
| **更麻烦的是** | 若 #68 修好 WS，这句话**又变成错的** ⇒ 无论写「自动刷新」还是「不自动刷新」，都会随 #68 过期 |
| **PM 裁决（方案 A）** | **删除整句**，改为**不承诺刷新时机**的中性表述：**「数据在进入页面时加载；以重新加载页面后的结果为准。」**<br>⇒ 对 WS 修没修**都成立** |
| **原则依据** | 指南是**说明书不是版本快照**。E1~E5 是「用户会当场撞上、必须知道」的**行为差异**（点了按钮会被拒）；「刷新时机」**不是用户操作的一部分**，不需要在操作指南里讲 ⇒ 与 E1~E5 的处理原则一致（PM Q-42「不写未落地/易变行为」） |
| **落地位置** | `g1` 章的 `caution` 块；**其余 `g2`~`g12` 章均未提刷新机制**（源码注释非用户可见文案，不进指南）⇒ **唯一需改处** |
| **架构师补充** | 该原则应作为**内容编制的通用规则**记入设计：**指南正文不描述会随发版变化的实现细节**（刷新时机、内部机制、轮询策略），只描述「用户能做什么、操作会被拒吗、报错怎么办」 |

#### 12.3.4 角色可见性矩阵（PRD V2.1 定稿 · 解唯一）

| 章节 | 标题 | ADMIN | SUPERVISOR | SALES | 对应页面 | 对应接口 |
|---|---|:-:|:-:|:-:|---|---|
| `g0` | 登录、界面与通用约定 | ✅ | ✅ | ✅ | `/login` | `/auth/login`、`/auth/refresh`、`/auth/nonce`、`/auth/logout` |
| `g1` | 首页看板与指标解读 | ✅ | ✅ | ❌ | `/` | `/dashboard/daily`、`/dashboard/daily/snapshots` |
| `g2` | 客户资料：导入、列表、详情与轨迹 | ✅ | ✅ | ✅ | `/customers` | `/customers`、`/customers/:id`、`/customers/:id/trajectory`、`/customers/import`、`/customers/:id/claim`、`/customers/:id/assign`、`/customers/:id/recycle` |
| `g3` | 公共池与抢领 | ✅ | ✅ | ✅ | `/pool` | `/pool`、`/customers/pool`、`/customers/:id/claim` |
| `g4` | 任务分配与回收 | ✅ | ✅ | ❌ | `/tasks` | `/customers`、`/customers/:id/assign`、`/customers/:id/recycle` |
| `g5` | 标签与系统标签 | ✅ | ✅ | ✅ | `/tags` | `/tags/dictionary`、`/tags/system`、`/customers/:id/tags`、`/customers/:id/tags/remove` |
| `g6` | 沟通记录与跟进登记 | ✅ | ✅ | ✅ | `/communications` | `/follow-ups`、`/follow-ups/:id` |
| `g7` | 绩效规则 | ✅ | ✅ | ✅ | `/performance/rules` | `/performance/rules`、`/performance/rules/immediate-recalc` |
| `g8` | 结算单与绩效结果 | ✅ | ✅ | ✅ | `/performance/results` | `/performance/results`、`/performance/my`、`/performance/results/:id/confirm`、`/performance/results/:id/pay`、`/performance/results/:id/new-version` |
| `g9` | 公共模板库 | ✅ | ✅ | ✅ | `/templates` | `/templates`、`/templates/defaults`、`/templates/visible`、`/templates/resolve`、`/templates/:id`、`/templates/:id/change-logs`、`/templates/:id/attachments`、`/templates/:id/attachments/:attachmentId/url` |
| `g10` | 我的模板（私有） | ✅ | ✅ | ✅ | `/templates/my` | `/templates`、`/templates/:id` |
| `g11` | 离职代管处置 | ✅ | ❌ | ❌ | `/templates/custody` | `/templates/admin-custody`、`/templates/:id/assign`、`/templates/:id/publish` |
| `g12` | 操作日志与审计 | ✅ | ✅ | ❌ | `/logs` | `/logs` |
| `g13` | 常见问题与错误码对照 | ✅ | ✅ | ✅ | —（本页） | 引用 `shared` 既有 `ERROR_CODE` |
| **可见数** | | **14** | **13** | **10** | | |

**嵌套性校验（本阶段更新）**：PRD V2.1 的 14/13/10 **严格嵌套成立**（`SALES ⊆ SUPERVISOR ⊆ ADMIN`）：

- SALES 缺 `g1`、`g4`、`g11`、`g12`（4 章）⇒ 14−4 = 10 ✅
- SUPERVISOR 缺 `g11`（1 章）⇒ 14−1 = 13 ✅
- ADMIN 不缺 ⇒ 14 ✅
- 且 `SALES 缺集 ⊋ SUPERVISOR 缺集` ⇒ **嵌套成立** ⇒ **C2 可加「可见集合嵌套」断言**（比只查计数更强，能防「把 `g11` 加给 SUPERVISOR」这类错）

##### ⭐ 章节归属的生成规则（PM 提供 · **内容源可直接按此规则生成**）

**章节归属不是自由变量，而是由该章目标页的 `requiredRole` 唯一决定** ⇒ 这就是嵌套性天然成立的原因：

| 目标页 `requiredRole` | 可访问角色 | 章节归属（自动） | 章节 |
|---|---|---|---|
| `ROLE.ADMIN` | ADMIN | `{ADMIN}` | `g11` |
| `ROLE.SUPERVISOR` | ADMIN + SUPERVISOR | `{ADMIN, SUPERVISOR}` | `g1` `g4` `g12` |
| `ROLE.SALES` | 三角色 | `{ADMIN, SUPERVISOR, SALES}` | `g2` `g3` `g5` `g6` `g7` `g8` `g9` `g10` |
| 无对应页（`g0` 登录 / `g13` FAQ） | 三角色 | `{ADMIN, SUPERVISOR, SALES}` | `g0` `g13` |

⇒ **内容源按此表生成即自动满足 C1/C2**（含嵌套性），**无需人工指定章节归属**。

> ⚠️ **注意**：此规则生成的是**章节级** `roles`。**块级** `roles` 仍需显式声明（PRD §12.4.3 的块级差异表，如 `g2` 的导入/分配/回收/明文手机号分属不同角色）⇒ **块级不得套用本规则**，必须逐块显式枚举。

##### C2 硬编码基准（主理人指定 · PM 复核一致）

```
ADMIN       = g0 g1 g2 g3 g4 g5 g6 g7 g8 g9 g10 g11 g12 g13   (14)
SUPERVISOR  = g0 g1 g2 g3 g4 g5 g6 g7 g8 g9 g10 g12 g13      (13)
SALES       = g0 g2 g3 g5 g6 g7 g8 g9 g10 g13                 (10)
```

C2 = 硬编码上述三组期望 id 集合，与内容源实际过滤结果逐 id 比对；**并额外断言 `SALES ⊆ SUPERVISOR ⊆ ADMIN`**。

> 阶段一基于 PRD V2.0 过期数字 13/11/9 曾推导出「6 组可行解 / 无法嵌套」，**该结论已随 V2.1 作废**（主理人与 PM 均已独立复核确认 V2.1 数字）。

##### 📄 内容清单规模更正（PM 自查 + 架构师独立复核）：**26 个小节**（非 27）

架构师用 Grep 从 PRD 磁盘版独立复核：`grep -oE '`g[0-9]+-s[0-9]+`' docs/产品需求_增量V2.0.md | sort -u | wc -l` ⇒ **26**，按章分布 `g0`=3 `g1`=1 `g2`=4 `g3`=2 `g4`=1 `g5`=3 `g6`=2 `g7`=1 `g8`=2 `g9`=3 `g10`=1 `g11`=1 `g12`=1 `g13`=1 ⇒ **合计 26**。

⇒ ~~**小节 id 不进运行时模型**~~ → **该裁决已被阶段三事实取代**（§12.6.3d D5）：小节 id **已在运行时模型内**（契约 §12.6.3 声明 `sectionId`，内容源实际携带 26 个）⇒ **C1 必须校验小节 id**（格式 `^g\d{1,2}-s\d{1,2}$` + 26 个 + 每 id 恰被 how/caution 引用 2 次）—— PRD §12.13 C1 明文如此要求，脚本此前**漏实现**，现已补上。

##### ✅ Q2 拍板落地：`g0` 与 `g13` 的 `relatedPages` **均为 `[]`**（PM 采纳方案 (a)，且规则更严）

| 章节 | 处置 | 理由 |
|---|---|---|
| `g0` | `relatedPages: []` | 登录章本就不该有「打开对应页面」（跳 `/login` 会登出）；且 `/login` **不在 `ROUTE_META` 的 12 条内**（独立公开路由，`router/index.tsx:29`） |
| `g13` | `relatedPages: []` | FAQ 章无目标页面 |

**⇒ C4 改为逐元素校验，空数组 `[]` 天然通过 —— 不引入任何「本章豁免」概念**（豁免是特例，空数组是通例）。

> **拒绝方案 (b)（允许集合含 `/login`）**：`/login` 是公开路由、无 `requiredRole`、是**登出后**才该去的页面 ⇒ 放进关联页集合会让「全体角色可达」判定失去意义（`requiredRole` 为 `undefined` 时恒可达），**等于给越权链接开后门**。

##### ⚠️ `/login` 越界引用的处理（PM 已修正其 PRD）

| 项 | 事实 | 处理 |
|---|---|---|
| `/login` 是否在 `ROUTE_META` 的 12 个 path 内 | ❌ **不在**（它是独立公开路由，`router/index.tsx:29`） | `g0` 的 `relatedPages` **置空** ⇒ 不渲染「打开对应页面」按钮（本来也不该从已登录页跳回登录页） |
| `findRouteMeta('/login')` 的返回值 | `undefined`（`router/meta.ts:36-38`） | ⇒ 按 PRD §0.4.2「无 meta 的 path 视为不可解析、不渲染」自动被过滤 |
| C3/C4 的允许集合 | **仍是 `ROUTE_META` 的 12 个 path**，**不含 `/login`、不含 `/guide` 自指** | 不变 |
| `g0` 的章节级 `relatedApis` | 保留 `POST /auth/login` 等 4 条 | 接口层与页面层是**两套清单**，`relatedApis` 不受 `ROUTE_META` 约束；`/auth/*` 是真实 controller 路径，C5 归一化后能命中 |

##### C6 判定基准加固（PM 采纳并加固）

**第一道防线 = 「`apps/admin/src/pages/` 下是否存在对应页面」**（而非「后端是否有接口」）；**关键词黑名单降为第二道防线**。

| 能力 | 后端 | 前端封装 | 前端页面 | C6 判定 |
|---|---|---|---|---|
| `/returns` 回流记录查询 | ✅ | ✅ `api/return.ts` **已写好** | ❌ 无 | **未开放**（有封装最易误判） |
| `/calls` 通话明细 | ✅ | — | ❌ `<Empty>` 占位 | **未开放** |
| `/thresholds` 阈值配置 | ✅ | — | ❌ 无 | 未开放 |
| `/users` 用户管理 | ✅ | — | ❌ 无 | 未开放 |
| 导出审批 / 微信验证管理 | ❌ / ❌ | — | ❌ | 未开放 |
| 登录连续失败锁定 | ❌ **未落地** | — | — | 未开放（E5） |

> **C6 关键词黑名单（第二道防线）**：阈值配置、通话明细、导出审批、微信验证、用户管理、回流记录（**白名单例外**：仅 `g1`/`g11` 的 `caution` 内允许「以下能力后台尚未开放」成组表述）；**登录失败锁定** 亦禁（E5）。

##### C7 正则坑（PM 采纳）

`(?<!\d)1\d{10}(?!\d)`（负向前后顾）+ **先剥掉 `relatedPages`/`relatedApis` 字段再扫正文**；**允许**项目既有脱敏格式 `138****2337`（`aes-gcm.service.ts:42-45`）。

##### `relatedApis` 只写静态路径（PM 裁决 Q3 采纳）

**只写静态路径**（`/customers/import`、`/performance/rules`），**不写 `:id` / `${id}` 动态路径** ⇒ C5 归一化只需处理尾斜杠与前缀，**`:id`/`${id}` 归一化分支可省**。
**代价（PM 已确认接受）**：动态路径的接口不在清单内 ⇒ 相应小节只标注页面路径，**不声称接口清单完备**。

##### 其他产品裁决（PM §三）

| # | 裁决 | 设计落位 |
|:-:|---|---|
| Q2 | 目录条目数 **必须 = 可见章节数**（14/13/10），**不做「可见但不在目录」的子章节** | `buildToc()` 只输出可见章节；不做子章节锚点 |
| Q4 | 「打开对应页面」用**路由内 `navigate`** | 与 `AppShell.tsx:54` 既有写法一致；不新开窗口 |
| Q5 | 打印时**强制展开**全部折叠卡片；**但打印本身已从 P1 降级为 P2-11，首版不做** | `guide.print.css` 归入 P1-14/P2-11 范围，**首版可不实现**（§12.3.5 已标「本轮 P0 可延后」） |

> 阶段一基于 PRD V2.0 的 13/11/9 曾推导出「无法嵌套」，**该结论随 PRD V2.1 更正为嵌套成立、解唯一**（§12.6.2 记录）。

#### 12.3.5 指南页文件清单（最终）

| # | 文件 | 动作 | 行数量级 | 说明 |
|---|---|---|---|---|
| 1 | `apps/admin/src/pages/guide/index.tsx` | **新增** | ~220–280 | 页面组件：顶部条 + 左侧 Anchor 目录 + 右侧 Collapse 卡片 |
| 2 | `apps/admin/src/pages/guide/types.ts` | **新增** | ~80–100 | §12.3.3 全部类型 |
| 3 | `apps/admin/src/pages/guide/model.ts` | **新增** | ~80–100 | `isVisible`（精确）/ `selectLinks`（超集）/ `visibleChapters` / `visibleBlocks` / `buildToc` / `countVisible` + **角色三级解析** |
| 4 | `apps/admin/src/pages/guide/guide.print.css` | **新增** | ~40–60 | P1-14 打印样式（本轮 P0 可延后） |
| 5 | `apps/admin/src/pages/guide/content/index.ts` | **新增** | ~40–60 | barrel：聚合 14 章 → `GUIDE_DOCUMENT` |
| 6 | `apps/admin/src/pages/guide/content/common.ts` | **新增** | ~150–220 | `g0`、`g1`、`g13` |
| 7 | `apps/admin/src/pages/guide/content/customer-pool.ts` | **新增** | ~180–260 | `g2`、`g3`、`g4` |
| 8 | `apps/admin/src/pages/guide/content/comms-tags.ts` | **新增** | ~180–260 | `g5`、`g6` |
| 9 | `apps/admin/src/pages/guide/content/performance.ts` | **新增** | ~160–240 | `g7`、`g8` |
| 10 | `apps/admin/src/pages/guide/content/template-log.ts` | **新增** | ~180–260 | `g9`、`g10`、`g11`、`g12` |
| 11 | `apps/admin/src/router/meta.ts` | **修改** | **+2 行** | 末尾追加 `{ path: '/guide', title: '操作指南' }` **+ 不设 `requiredRole` 的原因注释** |
| 12 | `apps/admin/src/router/index.tsx` | **修改** | **+2 行** | import + children 追加 `{ path: 'guide', element: guarded('/guide', <GuidePage />) }` |
| 13 | `tests/verify_guide_content.py` | **新增**（QA 承接） | ~300–420 | C1~C8，判定逻辑见 §12.3.8 |

**合计：新增 10 + 修改 2。**（阶段一估的「新增 8」因 `content/` 拆 5 文件 + 打印样式而修正为 10。）

**不改动**：`apps/api/**`（**零 diff**，验收 49）、`packages/shared/**`、`apps/admin/src/api/**`、`apps/admin/src/stores/**`、`apps/admin/src/components/AppShell.tsx`、`apps/admin/src/index.css`、`apps/admin/package.json`、`deploy/**`。

#### 12.3.6 两套语义的函数隔离（**PRD R3 已写死，设计层落位**）

```ts
// model.ts —— 内容归属：精确成员匹配
export function isVisible(roles: readonly Role[], role: Role | null): boolean {
  return roles.includes(role as Role);
}

// model.ts —— 关联页准入：超集语义，与 AuthGuard 同源
export function selectLinks(chapter: GuideChapter, role: Role | null): readonly string[] {
  return chapter.relatedPages.filter((path) => {
    const meta = findRouteMeta(path);          // router/meta.ts:36-38（现成但全仓零调用）
    if (meta === undefined) return false;        // 无 meta 的 path 一律不渲染
    if (meta.requiredRole === undefined) return true;
    return role !== null && roleAllows(role, meta.requiredRole);  // role.enum.ts:32-34
  });
}
```

| 规则 | 实现 | 依据 |
|---|---|---|
| 内容归属用**精确匹配** | `isVisible` 用 `roles.includes(role)` | PRD §12.5.3；§2 代码事实 |
| 关联页准入用**超集语义** | `selectLinks` 用 `roleAllows` + `findRouteMeta` | PRD R3；与 `AuthGuard.tsx:24` 同源 |
| 越权链接**整条不渲染** | `selectLinks` 返回过滤后的数组；**为空则按钮不渲染**（不是 disabled、不是点了打回 `/`） | PRD R3、验收 56 |
| 链接目标**不含 `/guide` 自指** | 内容编制约束 + **C3 断言**：`relatedPages` ⊆ `ROUTE_META` 的 12 个既有 path（**排除 `/guide` 自身**） | PRD P0-31 |
| 无 meta 的 path 一律不渲染 | `meta === undefined ⇒ false` | PRD P0-31 |

#### 12.3.7 角色解析的最终方案 —— **JWT 兜底保留，但降级为「防御性冗余」**

| 问题 | 结论 |
|---|---|
| #67 落地后还需要 JWT 兜底吗？ | **技术上不再需要**（store 第一级恒命中）；**但仍建议保留**，理由如下 |

| # | 保留理由 |
|:-:|---|
| 1 | **解耦**：指南页不应依赖「#67 已正确实现」这个前提。若将来 #67 被回滚、或 store 初始化顺序调整，指南页仍能正确按角色渲染 ⇒ **降级路径自身是需求的一部分**（PRD §12.7.1「已登录但角色异常 ⇒ 沿用既有 `toRole` 降级」） |
| 2 | **成本极低**：一个纯函数（解码 + `toRole` 降级），无网络、无副作用 |
| 3 | **失败路径必须优雅**：PRD 验收 55 要求「角色解析全失败 ⇒ 展示公共章节 + 请重新登录提示，**不展示任何角色专属章节**、不白屏」⇒ **「全失败」这个状态必须能被处理**，而两级解析是达成它的前提 |
| 4 | **与 #67 复用同一口径**：两处都必须用 `stores/auth.ts:64-69` 的 `toRole()` 降级 ⇒ 未知 role 一律降级为 SALES，**绝不因载荷异常放大权限** |

**最终解析链（`model.ts` 内实现，与 #67 逻辑同源但独立）**：

```
role 解析（三级）：
  ① useAuthStore((s) => s.role)          —— 正常路径（#67 落地后恒命中）
  ② 解 access token JWT 载荷取 role      —— 防御性兜底（#67 未落地/失效时）
       └─ 必须复用 toRole() 降级           —— 与 ① 同口径
  ③ null                                  —— 展示「公共章节 + 请重新登录」提示
```

**② 与 ③ 的实现边界（与 #67 的 `readSessionFromToken` 对齐，但**不共用代码**）**：

| 决策 | 说明 |
|---|---|
| **不共用** | #67 的函数放 `stores/auth.ts`（模块私有 + 导出供单测）；指南页在 `pages/guide/model.ts` 内实现自己的解析。**理由**：指南页与 #67 是**两个独立 PR / 两个发版批次**，共用代码会制造合并依赖与耦合。代价是 ~15 行逻辑重复 —— **可接受**（重复的是解码算法，不是业务口径；两者都用 `toRole` 保证语义一致） |
| 若 PM/主理人要求消除重复 | 备选：把 `readSessionFromToken` 提到 `packages/shared` 或 `apps/admin/src/utils/` 供两处引用 —— 但这会让指南页**依赖 #67 的 PR 先合入**，打破批次解耦。**本设计不采用** |

#### 12.3.8 静态校验 C1~C8 最终判定逻辑（**以 PM V2.2 定稿表为唯一权威**）

> ⚠️ **本表已整表替换**（PM 要求：不能只改一行，否则两套编号并存）。
> **PM 发现的根因**：PRD 内**两套 C1~C8 编号并存**且语义不同 ——
> - **V2.0 附录 C**：C7=「无 `setInterval`/业务 API 调用」、C8=「`requiredRole` = `ROLE.SALES`」
> - **V2.1/V2.2 §0.5 表格**：C7=「先剥 `relatedPages`/`relatedApis` 再扫正文」、C8=「内容自洽」
>
> ⇒ **两套编号语义不一致 ⇒ QA 脚本与文档必然错位。** 下表是**唯一权威版本**，覆盖此前全部版本；**V2.0 附录 C 整表作废**。

| # | 检查项 | 判定逻辑（可直接实现） | 自动？ |
|:-:|---|---|:-:|
| **C1** | 章节 id 唯一连续 **+ 顺序 + 小节 id** | ① id 集合恰 = `{g0..g13}`；无重复 / 缺号 / 多余；② **数组顺序 = `g0→g13` 升序**（渲染顺序由 id 决定，与文件分组解耦）；③ **小节 id** 格式 `^g\d{1,2}-s\d{1,2}$`、恰 **26** 个、每个恰被 **2** 个块引用（该小节 `how` + `caution`）、**不跨小节复用**；④ **成对邻接**：每个 `how` 块后紧跟同 `sectionId` 的 `caution` 块 | ✅ |
| **C2** | roles 合法 + 计数 + **嵌套** | ① 取值 ∈ `{ADMIN,SUPERVISOR,SALES}`、非空、无重复（章节级与块级同规则）；② **章节可见数 = ADMIN 14 / SUPERVISOR 13 / SALES 10**；③ **嵌套断言 `SALES ⊆ SUPERVISOR ⊆ ADMIN`** | ✅ |
| **C3** | 三段块齐备 | **kind 覆盖 `{what, how, caution}`**（每种至少 1 块；**块数不要求恰 3** —— §12.4.3 要求同章内按 `roles` 拆多个同 kind 块，如 `g2` 9 块 = 1 what + 4 how + 4 caution）；每块 `items` 非空；`how` 每条为单句可执行动作 | ✅ |
| **C4** | relatedPages **存在性 + 全体角色可达** | **逐元素**校验（**空数组 `[]` 天然通过 —— 不引入任何「本章豁免」概念**）：<br>① 每个 path ∈ `ROUTE_META` 的 **12 个 path**（断言该键集合，**不含 `/login`、不含 `/guide` 自指**）；<br>② 该页 `requiredRole` 对本章 `roles` **每个角色** `roleAllows` 通过 | ✅ |
| **C5** | relatedApis 可命中后端 | 能用**静态路径**在 `apps/api/src/modules/**` 的 controller 装饰器拼出（`@Controller('x')` + `@Get/@Post/@Put/@Delete('y')`）；**只写静态路径，不写 `:id`/`${id}`** ⇒ 归一化只需处理尾斜杠与前缀 | ✅（需归一化） |
| **C6** | 无未开放能力 | **判定基准 = `apps/admin/src/pages/` 下是否存在对应页面**（**不是**「后端有接口」）；**关键词黑名单仅作第二道防线**：阈值配置 / 通话明细 / 导出审批 / 微信验证 / 用户管理 / 回流记录（**白名单例外**：仅 `g1`/`g11` 的 `caution` 内允许「以下能力后台尚未开放」成组表述）；**登录失败锁定**亦禁（E5） | ✅ |
| **C7** | 无疑似手机号 | 负向前后顾 `(?<!\d)1\d{10}(?!\d)`；**先剥掉 `relatedPages`/`relatedApis` 字段再扫正文**；**允许**项目既有脱敏格式 `138****2337`（`aes-gcm.service.ts:42-45`） | ✅ |
| **C8** | **指南接入形态 + 内容自洽** | ① **`ROUTE_META` 中指南条目 `requiredRole` 键「不存在」**（断言键缺失，**非**等于 `undefined`）**且位于数组末尾**；② 指南页源码（`pages/guide/**`）无 `setInterval` / 定时器 / 业务 API 调用（无 `useWsEvent` / `apiGet` / `apiPost` / `api/client`）；③ 内容自洽（版本一致性人工） | ① ② 自动；③ 部分 |

> **C8 为三条合并**（PM 裁决）：「无 `requiredRole` + 位于末尾」与「零轮询/无业务请求」**本就同属「指南接入形态」约束**，合并为一条最自然；且 **C8 的编号语义与阶段一 §7.4 对齐**（当时 C8 即「内容自洽」）。
> **C4 的规则改写（比「豁免 `g13`」更干净）**：**空数组是通例、豁免是特例**。`g0` 与 `g13` 的 `relatedPages` 均为 `[]` ⇒ 逐元素校验自然通过 ⇒ **将来新增无关联页的章节同样只需 `[]`，无需改校验脚本**。
> **拒绝方案 (b)（允许集合含 `/login`）**：`/login` 是**公开路由**、无 `requiredRole`、且是**登出后**才该去的页面 ⇒ 放进关联页集合会让「全体角色可达」判定失去意义（`requiredRole` 为 `undefined` 时恒可达），**等于给越权链接开后门**。

#### 12.3.9 指南页任务分解（有序、含依赖）

| 任务 | 内容 | 文件 | 依赖 | 优先级 |
|---|---|---|---|:-:|
| **G1** | 内容源骨架：14 章 `id`/`title`/`roles`/`blocks`/`relatedPages`/`relatedApis`/`updatedAt` 全部预填，文案留空 | `content/*.ts`（6 个） | PRD 附录 E | P0 |
| **G2** | 类型定义 | `types.ts` | — | P0 |
| **G3** | 纯函数层：`isVisible` / `selectLinks` / `visibleChapters` / `visibleBlocks` / `buildToc` / `countVisible` + **角色三级解析**（含 `toRole` 复用口径） | `model.ts` | G2 | P0 |
| **G4** | 页面组件：顶部条 + Anchor 目录 + Collapse 卡片 + 越权链接整条不渲染 | `index.tsx` | G2, G3 | P0 |
| **G5** | 路由接入：`meta.ts` 末尾追加（**+ 不设 `requiredRole` 的原因注释**）+ `router/index.tsx` 注册 | `meta.ts`, `router/index.tsx` | G4 | P0 |
| **G6** | 内容文案填充（PM 提供，按 §5.3 对照表逐字核按钮名 + 附录 D 的 E1~E5 如实写） | `content/*.ts` | G1 | P0 |
| **G7** | 静态校验脚本 C1~C8 | `tests/verify_guide_content.py` | G1–G6 | P0 |
| **G8** | 打印样式（P1-14，本轮可选） | `guide.print.css` | G4 | P1 |
| **G9** | 窄屏目录折叠为顶部锚点条（PRD Q5） | `index.tsx` | G4 | P0 |

> **G1↔G6 可并行**：G1 预填骨架（我或工程师做），G6 由 PM 填文案 ⇒ 两批人并行，G6 完成后 G7 才能全绿。

#### 12.3.9b R3 · 水平菜单第 13 项是否溢出 —— **实测方案**（待 engineer-3 回传后执行）

> **本节只给方案，不起 dev server**（会与 engineer-3 的验证撞端口）。

##### 背景与风险

`AppShell.tsx:49-56` 用 antd `<Menu mode="horizontal">`，菜单项由 `ROUTE_META` 顺序生成。现有 **12 项**（`router/meta.ts:14-34`），加入 `/guide` 后变 **13 项**。
antd 水平菜单在宽度不足时会把尾部项收进 **「…」溢出菜单**（`OverflowMenu`）⇒ 若 `/guide`（数组末尾、水平菜单最右）被收进去，**「操作指南」入口将不可见** ⇒ 直接违反 PRD 验收第 39 条（三角色菜单末位均可见）。

##### 实测方案

| 项 | 内容 |
|---|---|
| **工具** | Playwright + Chromium（与 `tests/e2e/verify_f5_reload.js:14-28` 同款；该脚本已跑通真实浏览器登录、已封装 console error 收集） |
| **环境** | 目标环境：① 本地 dev（`pnpm --filter @keimai/admin dev`，5173）或 ② **生产** `https://www.chlszkj.com`（若 engineer-3 已发版）。**生产优先**（真实字体/缩放/窗口 chrome 宽度差异会改变溢出点） |
| **viewport** | **1280×800** 与 **1440×900** 两档（PRD §12.5.3 的目标宽度）；另建议补 **1024×768** 作为下界参考 |
| **前置** | 以 **ADMIN** 登录（ADMIN 菜单项最多 ⇒ 溢出压力最大）；再抽查 SALES（菜单项少，最可能不溢出） |
| **登录态** | `ACCOUNT` / `PASSWORD` 走环境变量注入，**不硬编码进仓库**（照 `verify_f5_reload.js:17-18`） |

##### 判定方法（**不靠肉眼**）

antd 溢出时会把被收起的项渲染进一个 `li.ant-menu-overflow-item`（可点击展开），并在其后插入一个**「…」触发器**（`.ant-menu-overflow-submenu`）。因此：

| 判定 | DOM 依据 |
|---|---|
| **溢出发生** | 存在 `.ant-menu-overflow-submenu`（或 `.ant-menu-overflow-item`）**且**「操作指南」**不在**顶层可见的 `.ant-menu-item` 文本集合中 |
| **未溢出** | `.ant-menu-item` 的 `innerText` 集合**包含**「操作指南」，且**不存在**溢出触发器 |
| **辅助** | 读取 `.ant-menu` 的 `scrollWidth` 与 `clientWidth`：`scrollWidth > clientWidth` ⇒ 已发生溢出（即使 antd 用了折叠动画） |

##### 判定脚本骨架（交 QA 执行；我已备好，只需填入账号）

```js
// tests/e2e/verify_menu_overflow.js —— 参照 verify_f5_reload.js 的登录与 console 收集
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'https://www.chlszkj.com';
const EXEC = process.env.LOCALAPPDATA + '\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

(async () => {
  const browser = await chromium.launch({ executablePath: EXEC });
  for (const vp of [{ width: 1280, height: 800 }, { width: 1440, height: 900 },
                    { width: 1024, height: 768 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.locator('input').nth(0).fill(process.env.ACCOUNT || 'admin');
    await page.locator('input').nth(1).fill(process.env.PASSWORD || '');
    await page.locator('button[type=submit], button:has-text("登录")').first().click();
    await page.waitForTimeout(3000);

    const visible = await page.locator('.ant-menu-item').allInnerTexts();
    const hasOverflow = await page.locator('.ant-menu-overflow-submenu').count();
    const metrics = await page.locator('.ant-menu').evaluate((el) => ({
      scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
    }));
    const guideVisible = visible.some((t) => t.includes('操作指南'));
    console.log(JSON.stringify({
      viewport: vp.width,
      guideVisible,
      hasOverflowTrigger: hasOverflow > 0,
      overflowing: metrics.scrollWidth > metrics.clientWidth,
      menuItems: visible,
    }));
    await ctx.close();
  }
  await browser.close();
})();
```

##### 触发条件与改法（若判定为溢出）

| 判定 | 处置 | 改动量 |
|---|---|---|
| **1280 与 1440 均可见** | ✅ 按 PRD 原方案落地，**不改 `AppShell`** | 0 |
| **1440 可见、1280 溢出** | ⚠️ 优先走 **PRD §4.1 备选**：把「操作指南」从水平菜单移到**顶栏按钮**（`AppShell.tsx:34-47` 的 `Space` 内，与「登出」同区）⇒ 水平菜单回到 12 项，永不溢出 | `AppShell.tsx` +1~2 行 + `router/meta.ts` 移除该条目（或保留但不进菜单） |
| **1280 即溢出**（说明现有 12 项本就临界） | 同上，**必须**走顶栏按钮方案 | 同上 |

##### 顶栏按钮方案的精确改法（备选，**仅在实测溢出时启用**）

| # | 位置 | 改法 |
|:-:|---|---|
| 1 | `apps/admin/src/router/meta.ts` | `/guide` 条目**保留**（`AuthGuard` 仍需它做路由准入），但**从菜单生成源中排除** |
| 2 | `apps/admin/src/components/AppShell.tsx` | ① 菜单过滤时排除 `/guide`（避免重复出现两个入口）；② 顶栏 `Space` 内加 `<Button size="small" onClick={() => navigate('/guide')}>操作指南</Button>` |
| 3 | 验收 | PRD 验收 39 条「顶部菜单最末位均出现操作指南」需**相应修订**为「顶栏提供操作指南入口」⇒ **必须先经产品确认**，不得由实现方自行改验收口径 |

> ⚠️ **第 3 条是关键**：改走顶栏按钮会**改变 PRD 已裁决的验收标准**。因此**只有产品确认后才可实施**；实现方不得以「菜单溢出」为由自行改动验收口径。

##### 与静态校验的关系

若最终走顶栏按钮方案，则：
- **C8** 的「`/guide` 位于 `ROUTE_META` 末尾」**仍然成立**（meta 条目位置不变，只是菜单不再从它生成）；
- 但**需新增一条校验**：水平菜单可见项**不得包含** `/guide`（避免重复入口）⇒ 可加进 `tests/verify_guide_content.py` 的 C8 子项，或由 QA 在 R3 实测脚本中断言「操作指南入口**有且仅有一个**」。

### 12.3.10b 内容源已交付（架构师产出 · 逐字转写 PRD §12.15 附录 E）

> **产出位置**：`apps/admin/src/pages/guide/content/`（6 个文件）。**只新增该目录下的文件**，未触碰 engineer-3 的 `index.tsx` / `types.ts` / `model.ts` 与 `router/` 两处 —— 无并发写冲突。

#### 逐字保真度（**已用脚本逐条比对 PRD 原文**）

| 项 | 结果 |
|---|---|
| 小节数 | **26**（`g0-s1` ~ `g13-s1`，与 PRD 附录 E 一致） |
| 步骤条数 | **80** |
| 注意事项条数 | **54** |
| **与 PRD 附录 E 的逐字差异** | **0** ✅（步骤与注意事项文本**逐字**一致，未润色、未改写、未补充） |

#### 文件清单

| 文件 | 行数 | 章节 |
|---|---|---|
| `content/common.ts` | 172 | `g0` 登录与通用约定、`g1` 看板、`g13` 错误码对照 |
| `content/customer-pool.ts` | 226 | `g2` 客户资料、`g3` 公共池、`g4` 任务 |
| `content/comms-tags.ts` | 156 | `g5` 标签、`g6` 沟通与跟进 |
| `content/performance.ts` | 121 | `g7` 绩效规则、`g8` 结算单 |
| `content/template-log.ts` | 228 | `g9` 模板库、`g10` 我的模板、`g11` 离职代管、`g12` 日志 |
| `content/index.ts` | 32 | 聚合导出 `GUIDE_CHAPTERS` / `GUIDE_DOCUMENT` / `GUIDE_CONTENT_VERSION` |

#### ★ 引擎师-3 需实现的 `types.ts` 契约（**按此实现即可，内容源已按此生成**）

内容源**只 import type**（无运行时依赖）⇒ `types.ts` 缺失时内容源仍可被 Node 求值，但 **tsc 会报错** ⇒ engineer-3 必须提供。

```ts
import type { Role } from '@keimai/shared';

export type GuideBlockKind = 'what' | 'how' | 'caution';

export interface GuideBlock {
  /** 三段式：是什么 / 怎么做 / 注意什么。 */
  readonly kind: GuideBlockKind;
  /** 块级可见角色（显式枚举，精确匹配）。同章可有多个同 kind 块以表达块级差异。 */
  readonly roles: readonly Role[];
  /** 该 kind 的文本条目；how 为有序步骤，what 为说明段，caution 为注意事项要点。 */
  readonly items: readonly string[];
  /** 溯源用小节 id（gN-sM），全局唯一；what 块无此字段。 */
  readonly sectionId?: string;
  // ★ 无块级 relatedPages —— 按 PM 裁决，关联页是**章节级**语义（见 §12.5b 冲突 1）
}

export interface GuideChapter {
  readonly id: string;                  // g0..g13
  readonly title: string;
  readonly roles: readonly Role[];       // 章节级可见角色
  readonly blocks: readonly GuideBlock[];
  readonly relatedPages: readonly string[];  // 章节级：本章关联的页（按章节 roles 判可达）
  readonly relatedApis: readonly string[];   // 章节级：静态路径（不含 :id）
  readonly updatedAt: string;           // ISO 日期
}

export interface GuideDocument {
  readonly contentVersion: string;
  readonly updatedAt: string;
  readonly chapters: readonly GuideChapter[];
}
```

**内容源实际使用的导出名（必须一致，否则 engineer-3 与 QA 对不上）**：

| 位置 | 导出名 |
|---|---|
| `content/index.ts` | `GUIDE_CHAPTERS`、`GUIDE_DOCUMENT`、`GUIDE_CONTENT_VERSION` |
| `content/common.ts` | `commonChapters` |
| `content/customer-pool.ts` | `customerPoolChapters` |
| `content/comms-tags.ts` | `commsTagsChapters` |
| `content/performance.ts` | `performanceChapters` |
| `content/template-log.ts` | `templateLogChapters` |

> ⚠️ **四点实现约束**（都是实测踩过的坑，engineer-3 请照做）：
> 1. **import 必须带 `.ts` 扩展名**（`from './common.ts'`）—— Node ESM 求值要求显式扩展名；Vite/tsc 均兼容（`tsconfig.json` 已开 `allowImportingTsExtensions: true`）。
> 2. **数组/对象字面量末项不要带尾逗号** —— Node `--experimental-strip-types` 会抛 `ERR_INVALID_TYPESCRIPT_SYNTAX`。
> 3. 导出名必须是**合法标识符**（文件名含连字符 ⇒ 导出名用 camelCase，不能 `CUSTOMER-POOL_CHAPTERS`）。
> 4. **渲染顺序直接用 `GUIDE_CHAPTERS` 的数组顺序，不要自己再排** —— 内容源聚合入口已按 `g` 后数字**显式排序**（§12.6.3b D1 修复），保证 `g13`（常见问题）在末位，符合 PRD §12.5.2。**若在 `model.ts` 里二次排序或按文件顺序渲染，会把 FAQ 章挪到第 3 位。**
>
> ⚠️ **`GuideBlock` 只有 `items` 一个文本字段**（没有 `paragraphs` / `steps` / `cautions`，也没有 `level`）—— §5.1 与 §12.3.3 里的旧草案**已作废**，照它们实现会 `tsc` 报错。`caution` 渲染统一 `type="warning"`。

### 12.3.11 静态校验脚本 `tests/verify_guide_content.py`（架构师已交付 · QA 承接维护）
> **本节记录脚本的实现要点**，便于 QA 接手与后续维护。脚本本身已落地。

| 项 | 实现 |
|---|---|
| **语言/依赖** | Python 3.13 **仅标准库**（re / json / subprocess / pathlib / dataclasses / os / sys）；**不引入第三方包**；不执行 pnpm / tsc / npm build / docker |
| **额外运行时** | 本机 **Node 22**（`--experimental-strip-types`）实跑 TS 常量做跨语言求值 —— 与 `tests/verify_m1.py` 的 `verify_jwt_payload.js` 同一套路 |
| **风格对齐** | 参照 `tests/verify_m1.py`：`Result` dataclass（cid / title / status / expected / actual / loc / reason）、`check()` 装饰器注册、`require()` / `skip()` 抛异常、逐条 PASS/FAIL/SKIP 报告、落盘 md 报告、退出码 0/1 |
| **报告落盘** | `tests/guide_content_verification_report.md`（`--no-report` 可只打印） |
| **退出码** | 0 = 全 PASS；**1 = 有 FAIL**；**2 = 有 SKIP**（前置产物缺失 ⇒ 如实标注，绝不冒充通过） |
| **沙箱开关** | 环境变量 `GUIDE_VERIFY_ROOT` 可把「被校验仓库根」指向别处（QA 可在临时工作副本上跑，不污染真实工作区） |

##### ★ 关键实现选择：**不用正则解析 TS，用 Node 实跑求值**

内容源是「结构化 TS 常量」，正则去猜对象边界极易被换行 / 嵌套 / 可选链骗过。脚本改为：

```
node --experimental-strip-types --input-type=module -e
  "import { GUIDE_DOCUMENT } from 'file:///…/content/index.ts'; …JSON.stringify(out)"
```

⇒ 拿到的是**真实语义**：`ROLE.ADMIN` 被解析成 `'ADMIN'`、`as const` 被正确读出、模板字符串被求值。

| 实现细节 | 说明 |
|---|---|
| 路径必须转 **file:// URL** | Windows 下把 `F:\…` 绝对路径直接喂给 ESM loader 会抛 `ERR_UNSUPPORTED_ESM_URL_SCHEME`（协议 `f:`）⇒ 用 `Path.as_uri()` |
| 模块不存在 ⇒ **SKIP 而非 FAIL** | `ERR_MODULE_NOT_FOUND` 判定为「前置产物缺失」，不冒充契约违约 |
| 入口定位 | 优先 `content/index.ts` 导出 `GUIDE_DOCUMENT`；兜底扫「含 `chapters` 字样的 .ts」；再兜底取首个 `export const X` |
| `ROUTE_META` | 同样用 Node 直接 `import` `router/meta.ts` 求值 ⇒ 拿到真实的 `path` / `requiredRole`（**不手抄 12 条**，避免脚本与代码两处维护） |
| `roleAllows` | 在 Python 侧**复刻** `packages/shared/src/enums/role.enum.ts` 的超集语义（ADMIN ⊃ SUPERVISOR ⊃ SALES）—— 注意这是**页面准入**语义，与内容归属的**精确匹配**语义不同 |

##### 逐项实现要点

| 项 | 实现要点 | 防什么错 |
|---|---|---|
| **C1** | id 集合恰 = `{g0..g13}`；无重复；**数组顺序 = `g0→g13` 升序**（渲染顺序由 id 决定）；**小节 id**：格式 `^g\d{1,2}-s\d{1,2}$`、恰 **26** 个、每个恰被 **2** 个块引用（该小节的 `how` + `caution`）、不跨小节复用、**成对邻接**（`how` 后紧跟同 id 的 `caution`）；章节级与块级 `roles` 非空 / 取值合法 / 无重复 | 目录锚点指到不存在的章节 / **小节 id 拼错、漏写或错位** |
| **C2** | 硬编码三组期望 id 集合（**不从内容源推导** —— 否则退化成「自己和自己比」）；外加**嵌套断言** `SALES ⊆ SUPERVISOR ⊆ ADMIN` | 可见角色声明错 |
| **C3** | **kind 覆盖 `{what,how,caution}`**（每种至少 1 块；**块数不要求恰 3** —— §12.4.3 要求同章内按 `roles` 拆多个同 kind 块）；每块 `items` 非空；`how` 块 `items` 每条为非空字符串 | 说明书变半截 |
| **C4** | **逐元素**校验：path ∈ `ROUTE_META` 的 12 条、**不含 `/login` 与 `/guide` 自指**；目标页 `requiredRole` 对本章 `roles` **每个角色** `roleAllows` 通过 | 点「打开对应页面」被静默打回首页 |
| **C5** | 从 `apps/api/src/modules/**/controller.ts` 提取真实路径（**按 `@Controller` 切段**，支持一个文件多个 controller 类 —— 如 `tag.controller.ts` 同时有 `tags` 与 `customers/:id/tags`）；归一化 `:id`/`${id}`/尾斜杠；**额外断言不含 `/api/v1` 前缀** | 接口路径写错 / 与后端漂移 |
| **C6** | **第一道**：确认 6 项未开放能力在前端**确无页面目录**（判定基准是页面存在性，**不是**后端接口 —— `/returns` 前端 `api/return.ts` 都封装好了只差页面、`/calls` 沟通页「通话」Tab 是 `Empty` 占位，两者后端接口都真实存在）；**第二道**：关键词黑名单（`g1`/`g11` 的 caution 有「尚未开放」白名单例外） | 把不存在的入口写进正文 |
| **C7** | `(?<!\d)1\d{10}(?!\d)`；**先剥 `relatedPages`/`relatedApis` 再扫正文**；允许 `138****2337`；额外校验脱敏号形态（3+4+4） | 真实手机号随前端包外泄 |
| **C8** | ① **`/guide` 条目 `requiredRole` 键「不存在」** —— **用「键是否出现在该条目源码文本中」判定**，比 `Object.hasOwnProperty` 更严：写成 `requiredRole: undefined` 键仍存在 ⇒ 必须 FAIL；② 该条目是数组**最后一条**；③ `pages/guide/**` 源码无 `setInterval`/`setTimeout`/`useWsEvent`/`apiGet`/`apiPost`/`axios`（**注释里也算**）；④ `contentVersion` 形如 `x.y.z`、每章 `updatedAt` 形如 `YYYY-MM-DD`；⑤ `g13` 引用的 18 个错误码在 `shared` 的 `ERROR_CODE` 里有同名常量，且**正文不出现未登记的 4 位错误码** | 破坏纯静态契约 / 让 F5 后指南页打不开 |
| **C9** | 文档-内容源-契约**三方**一致性（设计文档 / PRD 附录C ↔ 内容源）：① 现行契约字段 ⊇ 内容源实际使用；② 旧字段小节须标作废；③ 渲染要求不得引用模型未提供的字段；④ PRD 附录C 行不得含旧字段名、C1 行须含「小节 id/26/邻接」；⑤ 设计文档 2 处 C1 行须含全部 4 条子判定；⑥ 版本号单一来源 | 三个来源各自有独立于它的守卫 ⇒ 任一处漂移被另外两处发现 |
| **C10** | **内容源 ↔ 上游 PRD 附录 E 逐字一致（单向）**：步骤 + 注意事项**逐条**比对（134 条），小节集合也须一致；失败信息含 PRD 行号 + sectionId + 两侧原文 | 上游改了、下游没同步 ⇒ 把「文档与实现同步」变成机器强制 |
| **C9** | **文档-内容源-契约三方一致性**：① 现行契约（§12.6.3）声明字段 ⊇ 内容源实际使用字段；② 含旧契约字段名的小节须带作废标记；③ 渲染要求不得引用模型未提供的字段；④ **PRD 附录 C** 的 C1~C8 行不得引用旧字段名、且 C1 行须含「小节 id / 26 / 邻接」；⑤ **设计文档 2 处 C1 行**须含全部 4 条子判定；⑥ **版本号单一来源**（`VERIFIER_VERSION` 常量，硬编码即 FAIL） | 三个来源**各自**有独立于它的守卫（内容源 ← C1~C8；PRD 附录 C ← C9④；设计文档 ← C9①③⑤）⇒ 任一处漂移都被另外两处发现 |
| **C10** | **内容源 ↔ 上游 PRD 附录 E 逐字一致（单向）**：内容源的 `how`/`caution` 条目必须逐条等于 PRD §12.15 附录 E 对应小节的「步骤（有序）」「注意事项」两列；小节集合也必须一致（上游加了行但下游没同步 ⇒ FAIL） | 上游改了、下游没同步 —— 把「文档与实现同步」从**记忆里的纪律**变成**机器强制**（PM 裁决：常驻 / 单向 / 逐字全量 / 不降级 WARN / 不退化只校验条数） |

##### C10 的解析规则（**由实测确定，不假设** —— PM 明确要求「以内容源实际形态为准」）

| 环节 | 规则 | 实测依据 |
|---|---|---|
| 定位附录 E 表 | **按列位置**判定（`章节 \| 小节 id \| 归属角色 \| 步骤（有序） \| 注意事项 \| 关联页面`） | ⚠️ §12.6.1 的「实现口径（块级落法）」行**整行也含**「小节 id / 步骤 / 注意事项」三个词 ⇒ 按「整行包含」定位会**误判成表头**（实测踩到） |
| 步骤分项 | 分隔符 = **`→` 且其后紧跟下一个步骤的编号**（正则 `\s*→\s*(?=\d)`）；再剥前导编号 `^\d+\s*` | ⚠️ `g3-s1` 的步骤**含括号内的 `→`**（`看排序（最近系统标签置顶→回流序号倒序）`）⇒ 按 `→` 朴素切分会把 3 步切成 4 步（实测踩到） |
| 注意分项 | 分隔符 = 全角 **`；`** | 实测 26/26 行可复现内容源分项 |
| 无步骤的行 | 整格算**一条** | `g0-s3`（术语表）、`g13-s1`（错误码表）**不是步骤列表** ⇒ 内容源各存 1 条 |
| 归一化 | 两侧都剥 `**` 与 `` ` ``、折叠空白 | 内容源**保留**了 `**`/`` ` ``（如 `**查看会写操作日志**`）⇒ 归一化必须**两边一致**，不能只对一侧做 |

**⇒ 验证：按上述规则解析 PRD，134 条逐条比对、0 差异 ⇒ 规则完全复现内容源**（解析正确性由「零差异」自证，不靠假设）。

##### ⚠️ 三个实现中踩到的坑（已修，记录备查）

| # | 坑 | 修法 |
|:-:|---|---|
| 1 | **Windows 绝对路径喂给 Node ESM** ⇒ `ERR_UNSUPPORTED_ESM_URL_SCHEME`（协议 `f:`） | `Path.as_uri()` 转 `file://` URL |
| 2 | **字符串序排序章节 id** ⇒ `g10` 排到 `g2` 之前，「集合相同」也判不相等（假 FAIL） | 排序键改为**按 g 后数字**排（`chapter_order()`） |
| 3 | **一个 controller 文件里多个 `@Controller` 类** ⇒ 只取第一个，`/customers/:id/tags` 等路径整段漏掉（假 FAIL） | 按 `@Controller` 出现位置**切段**，逐段提取方法装饰器 |

##### 验证器自测（架构师已做，**结果真实**）

用 11 组合成夹具（1 组「全部正确」+ 10 组「逐项注入缺陷」）跑真实脚本，确认**每项判定都按预期 PASS/FAIL**：

| 夹具 | 期望 | 实测 |
|---|---|---|
| 全部正确 | C1~C8 全 PASS，exit 0 | ✅ 一致 |
| 章节 id 拼错（`g2`→`g2x`） | C1 FAIL | ✅ |
| 章节 roles 声明错（`g5` 收窄为 ADMIN） | C2 FAIL | ✅ |
| 缺 `caution` 块 | C3 FAIL | ✅ |
| 关联页不存在（`/nope`） | C4 FAIL | ✅ |
| 关联接口不存在（`/no-such-api`） | C5 FAIL | ✅ |
| 正文含未开放能力关键词 | C6 FAIL | ✅ |
| 正文含真实手机号 `13800138000` | C7 FAIL | ✅ |
| `relatedApis` 误带 `/api/v1` 前缀 | C5 FAIL | ✅ |
| meta 误加 `requiredRole` | C8 FAIL | ✅ |
| meta 指南条目不在末尾 | C8 FAIL | ✅ |

> ★ **自测过程中 C4 抓出了「设计夹具」自己的真实缺陷**：`g2`（三角色全可见）链到了 `/tasks`（SUPERVISOR 独占）⇒ SALES 点进去会被打回首页。**这正是 C4 存在的意义**，已据此修正夹具。⇒ **C4 的「全体角色可达」判定不是纸上谈兵，它确实会抓出真实缺陷。**

##### 当前状态

| 前置 | 状态 |
|---|---|
| 内容源 `pages/guide/content/` | ⬜ engineer-3 施工中 ⇒ C1~C7 当前为 **SKIP**（前置缺失，如实标注） |
| `router/meta.ts` 的 `/guide` 条目 | ⬜ 尚未提交 ⇒ **C8 当前为 FAIL**（如实报出，不冒充通过） |
| 脚本自身 | ✅ 已完成并自测通过 |

#### 12.3.10 指南页验收标准（可判定，合并 PRD §12.9 验收 39~57）

| # | 场景 | 判定 | 来源 |
|:-:|---|---|---|
| 39 | 三角色入口 | 菜单**最末位**均出现「操作指南」，三者均能打开 | PRD |
| 40 | 未登录访问 | 跳 `/login`，登录后回 `/guide` | PRD |
| 41 | 章节过滤 | 可见集合 = **14 / 13 / 10**；**目录条目数 = 可见章节数** | PRD |
| 42 | 块级差异 | SALES 的 `g2` **不出现**「导入 Excel」「分配」「回收」「明文手机号」步骤 | PRD |
| 43 | **零业务请求** | Network 面板**无任何业务 REST**；无定时器；零 404 零报错 | PRD |
| 44 | 页面跳转 | 点「打开对应页面」落到 `relatedPages` 声明的真实路由，且**当前角色确实可达** | PRD |
| 45–47 | 静态校验 C1~C6 | 全绿 | PRD |
| 48 | 错误码对照 | `g13` 每条错误码都能在 `packages/shared` 找到同名常量（已核实 `40910`/`40911`/`40916`/`40921`/`40922`/`42204`/`42205`/`42206`/`42208`/`42209`/`42210`/`42211`/`42212`/`42213`/`40301`/`40302`/`40101`/`40903` **全部存在**） | PRD + 实测 |
| 49 | **不回归既有功能** | 既有 12 页菜单顺序与可见性、按钮门槛、WS 自动刷新、`ROUTE_META` 原有条目**零变化**；`apps/api` **零 diff** | PRD |
| 51 | 登录后首次进入 | 菜单末位可见、页面打开、章节集合 = 当前角色、顶部角色标签正确 | PRD |
| 52 | **刷新后进入** | **页面仍可打开**、**菜单项仍可见**、章节集合正确、**不白屏不跳回 `/`** | PRD |
| 53 | 刷新后从菜单进入 | 入口可见可点；**其余 12 项菜单不显示属既有缺陷不在本轮**，但指南入口不得消失 | PRD |
| 54 | 未登录 + `from` 回跳 | 跳 `/login` → 登录后回 `/guide` | PRD |
| 55 | **角色解析全失败** | 展示公共章节 + 「请重新登录」；**不展示任何角色专属章节**；不抛未捕获异常；不白屏 | PRD |
| 56 | **越权链接过滤** | SALES 视图下指向 `/templates/custody`、`/logs`、`/tasks`、`/` 的链接**整条不渲染** | PRD |
| 57 | **实现不一致如实标注** | `g9`/`g2`/`g3`/`g5`/`g0` 五章**均**写明 E1~E5 | PRD |

> **验收 52/53 与 #67 的关系**：批 1 落地后，52/53 的「章节集合正确」由 store 第一级保证；**即使 #67 未落地**，指南页自己的 JWT 兜底（§12.3.7）也能保证 ⇒ **验收不阻塞于 #67**。

---

### 12.5b ⚠️ 落地过程中发现的 **2 处 PRD 内部冲突**及裁决（架构师裁决 · 需 PM 确认）

> 这两处是**写内容源时才暴露**的：PRD 的两条款互相矛盾，按字面实现会立刻让 C4/C6 判 FAIL。已按「与运行时行为一致、且不违反 PRD 意图」的原则裁决，**并已让校验脚本与内容源一致**。请 PM 复核这两条裁决。

#### 冲突 1：C4「对本章 roles 每个角色可达」 vs §12.15 的 `g2` 关联页面分布

| 环节 | PRD 原文 | 出处 |
|---|---|---|
| C4 ② | 该页 `requiredRole` 对**本章 `roles`** 每个角色 `roleAllows` 通过 | §12.13 附录 C |
| `g2` 章节 roles | ADMIN ✅ / SUPERVISOR ✅ / SALES ✅ | §12.4.2 矩阵 |
| `g2` 关联页面 | `/customers` + **`/tasks`** | §12.15 末注「关联页面分布」 |
| `/tasks` 门槛 | `requiredRole: ROLE.SUPERVISOR` ⇒ **SALES 不可达** | `apps/admin/src/router/meta.ts` |

⇒ **C4 与 §12.15 互斥**：SALES 在 `g2` 看到章节，却有本章声明的 `/tasks` 页对它不可达。

**★ PM 复核结论（已定稿）：这是 PRD 的内容错误，不是校验逻辑问题。**

| 项 | PM 裁决 |
|---|---|
| **根因** | `g2` 是「客户资料」章，其关联页本就该是 `/customers`（用户在这一章学的是「在客户资料页做分配/回收」）。**「分配/回收」按钮在 `/customers`（`customers/index.tsx:230,241`）与 `/tasks`（`tasks/index.tsx:143,154`）两页都有** ⇒ PRD 附录 E 把 `g2-s3` 的关联页写成了 `/tasks`，是**把两个章的关联页混了**。`/tasks` 属 `g4`「任务分配与回收」章。 |
| **修正** | `g2-s3` 关联页 → `/customers`（附录 E 第 1288 行 + 第 1312 行汇总行，两处） |
| **Q-A 口径** | **按章节 `roles` 判**（PM 三条理由）：① 章节级 `relatedPages` 表达「这一章讲的是哪个页面」，是章节的语义属性；② **运行时渲染的也是章节级**（章节头部「打开该页面」按钮用章节的 pages）⇒ **校验口径必须与渲染口径一致**，否则出现「校验说可达、渲染却进不去」的缺口；③ **不需要**「哪个块引用了哪个 page」的映射结构（它换来的只是「章节声明自己无权访问的页面」这个本不该存在的状态） |
| **Q-B 答案** | `g2` 的 `relatedPages` **不含** `/tasks` |

**⇒ 设计已按 PM 裁决调整（内容源 + 校验脚本均已改）：**

| 调整项 | 变更前 | 变更后 |
|---|---|---|
| 内容模型 | 含块级 `relatedPages`（我上一轮自创的层） | **移除块级 `relatedPages`**，回到 PRD §12.6.2 原始模型（`relatedPages` / `relatedApis` 均为**章节级**） |
| `g2` 章节级 | `['/customers', '/tasks']`（按可达性过滤得来） | **`['/customers']`**（按 PM 修正后的 PRD 原文） |
| C4 校验 | 章节级（按章节 roles）**+** 块级（按块 roles） | **仅章节级，按章节 roles**（PM 口径） |
| C4 附加 | 无 | 新增**语义提示**（PM §2.1 建议）：关联页可达但与该章主页面（§12.4.2 推导）不符时**提示但不判 FAIL**（避免过拟合） |

> **修正后实跑**：C1~C7 **全 PASS**；C4 语义提示机制已自测（注入 `/customers` 到 `g1` ⇒ 提示「该章主页面是 `/`」⇒ 还原）。

#### 冲突 2：附录 A「登录连续失败锁定 **不写**（E5）」 vs 附录 E `g0-s1` 要求写「**当前无连续失败锁定**（E5）」

| 环节 | PRD 原文 | 出处 |
|---|---|---|
| 附录 A | 登录连续失败锁定 → **不写**（E5） | §12.11 |
| 附录 D E5 | 指南 `g0` **不得**写「连续错误**会**锁定」，避免教错用户 | §12.14 |
| 附录 E `g0-s1` | 注意事项：**当前无连续失败锁定**（E5） | §12.15 |

⇒ 三处其实**指向同一个意图**：不是「不许提这件事」，而是「**不许说会锁定**（那是教错用户）」；「**当前无**连续失败锁定」是**如实否证**，正是 E5 要的写法。

**裁决（已落）**：**C6 的关键词表拆成两类** ——
| 类别 | 判定 | 举例 |
|---|---|---|
| 「能力被描述成可用」 | 命中即 **FAIL** | 阈值配置、通话明细、导出审批、微信验证、用户管理、回流记录 |
| 「肯定语境的失败锁定表述」 | 命中即 **FAIL** | 连续错误**会**锁定、失败**将**锁定、锁定 15 分钟 |
| 「否定语境（如实否证）」 | **允许**（PRD E5 明确要求写） | 当前**无**连续失败锁定、尚未开放、未落地 |

**内容源已按此落地**：`g0-s1` 的注意事项含「**当前无连续失败锁定**（E5）」⇒ **C6 PASS**。

---

### 12.6 阶段二待确认与交接

#### 12.6.1 PRD 内部冲突 —— **已由 PM 修正（V2.2）**

| # | 冲突 | PRD 位置 | 状态 |
|:-:|---|---|:-:|
| **Q1** | 附录 C 的 C8 写「`ROUTE_META` 中指南条目 `requiredRole` = `ROLE.SALES`」，与 R1「不设 `requiredRole`」矛盾 | `docs/产品需求_增量V2.0.md` §12.13 C8 行 vs §12.16 R1 | ✅ **PM 已修正为「指南条目无 `requiredRole` 且位于数组末尾」** |

#### 12.6.2 `relatedPages` 空值与越界 —— **已由 PM 修正**

| # | 问题 | PM 的修正 | 设计落位 |
|:-:|---|---|---|
| **Q2** | `g13` 的 `relatedPages` 为空（附录 E 写「—（本页）」）⇒ C4「relatedPages 非空」会 FAIL | PM：`g13` 的 `relatedPages` 保持空（FAQ 章无接口、无跳转目标）⇒ **C4 对 `g13` 豁免「非空」要求** | C4 判定逻辑显式写明「`g13` 豁免非空，但 `relatedPages` 必须为空数组（不得填自造 path）」 |
| **Q3** | `g0` 的 `relatedPages` = `/login`，而 `/login` 不在 `ROUTE_META` 的 12 条里 ⇒ C3/C4 FAIL | PM：`g0-s1` 的**关联页面置空** ⇒ `g0` 章 `relatedPages` 为 `[]`；**C3/C4 允许集合仍是 12 个 path，不含 `/login`、不含 `/guide` 自指** | 无需任何豁免；`g0` 章不渲染「打开对应页面」按钮 |

> ⇒ **PM 的两项修正使 C3/C4 无需任何硬编码豁免**，校验逻辑保持纯净（`g0` 与 `g13` 的 `relatedPages` 均为 `[]`，被「非空」断言豁免的唯一例外只有 `g13` 的 `relatedApis`）。
> ⇒ **本节两项均已闭环，阶段二不再有阻塞项。**

#### 12.6.3 交接项汇总

| # | 交接项 | 责任方 | 状态 |
|---|---|---|:-:|
| H-A | **#67 最终设计定稿**（Q-A=甲 / Q-B=B3 / Q-C=不做，1 文件，零竞态） | 架构师 → 工程师 | ✅ 本章 §12.1、§12.0.1 |
| H-B | **#68 最终设计定稿**（含 namespace 修正 + `/ws/` 无消费者 + 第三处 nginx + **影响面扩大**） | 架构师 → 工程师 | ✅ 本章 §12.2；⚠️ **主理人 §11.2 的「前后端零改动」结论已被真实 IoAdapter 实测推翻** |
| H-C | **指南页最终设计定稿**（文件清单 / 组件 / 数据结构 / 任务分解 / 验收） | 架构师 → 工程师 + QA | ✅ 本章 §12.3 |
| H-D | **PRD 两套 C1~C8 编号并存 ⇒ 整表替换为 PM V2.2 定稿表** | PM-2（已出定稿表）+ 架构师（已并入 §12.3.8） | ✅ **已闭环** |
| H-E | **Q2 拍板**：`g0`/`g13` 的 `relatedPages` 均 `[]`；C4 改逐元素校验、无豁免机制 | PM-2（已裁决）+ 架构师（已并入 §12.3.4） | ✅ **已闭环** |
| H-F | **内容文案填充**（26 小节 + E1~E5 + `g1` 刷新机制中性表述） | PM-2 | ⬜ 待开工（G6） |
| H-G | **WS 连接鉴权缺失**独立立项 | 主理人 | ⬜ 建议单独立项（§12.2.4） |
| H-H | **B 路径（token 过期自动续期）**独立立项 | 主理人 | ⬜ 建议单独立项（§12.1.6 B3） |
| H-I | **阶段一 §4 结论随 PRD V2.1 更正**（13/11/9 → 14/13/10，解唯一且嵌套成立） | 架构师 | ✅ 已更正（§12.3.4） |
| H-J | **R3 水平菜单第 13 项是否溢出** | QA | ⬜ **需真实浏览器实测**（1280/1440）；备选方案已写进 PRD §4.1（改走顶栏按钮） |
| H-K | **`g1` 刷新机制文案的方案 A（不承诺刷新时机）需主理人确认** | PM-2 已提请 | ⬜ **待主理人裁决**（PM 已单独同步） |
| H-L | **`tests/verify_guide_content.py` 静态校验脚本** | 架构师（已交付）→ QA 接手维护 | ✅ **已交付**（§12.3.11，11 组合成夹具自测全绿；对真实内容源 7 PASS / 1 FAIL，C8 因 engineer-3 未提交 `/guide` 路由而如实 FAIL） |
| H-M | **R3 水平菜单溢出实测方案** | 架构师（已出方案 §12.3.9b）→ QA 执行 | ⬜ **待 engineer-3 回传后派工执行** |
| H-N | **内容源 `content/*.ts`（6 文件）已产出** | 架构师（已交付）→ engineer-3 消费 | ✅ **已交付**（§12.3.10b；26 小节 / 80 步骤 / 54 注意事项，**与 PRD 逐字差异 0**） |
| H-O | **engineer-3 按 §12.3.10b 契约实现 `types.ts`** | engineer-3 | ⬜ **待办**（内容源只 `import type`，缺 `types.ts` 时 tsc 会报错） |
| H-P | **PRD 两处内部冲突的裁决复核**（C4 章节级/块级拆分、E5 否定语境） | PM-2 | ⬜ **待复核**（§12.5b；已按「与运行时行为一致且不违 PRD 意图」裁决并落地，脚本与内容源已一致） |

> ⇒ **阶段二设计侧已无阻塞项**（H-F 是内容生产的排期问题，H-J/H-K 是落地前后的事项）。
> ⚠️ **#68 影响面已升级**（§12.2.3.1）：WS 是**全站数据新鲜度的唯一来源**（`refetchOnWindowFocus: false` + 全仓零定时器）⇒ 影响的是**全部 12 个页面的数据新鲜度**，不只是「实时推送功能」。建议主理人据此排优先级。

#### 12.6.3b 阶段三自查发现并修复的 **6 个真实缺陷**（PM 复核「内容源合格」**之后**）

> **背景**：PM 已独立复核内容源并裁定「保持你这版、engineer-3 直接消费」。**我在接受该裁定后仍做了两轮自查**，发现 6 个 PM 复核范围**未覆盖**的缺陷 —— 均为**真实缺陷**（非风格问题），已全部修复 + 加了机器守卫。**其中 D6 是我自己的负向自测污染了内容源**（如实记录，§12.6.3f）。
>
> **D4 是 PM 提议「G2/G3 机器化」时我做作用域勘察的过程中发现的** —— 即：把 G2/G3 变成检查的那一刻，就先撞上了它要防的那类错。

| # | 缺陷 | 影响 | 根因 | 修复 | 守卫 |
|:-:|---|---|---|---|---|---|
| **D1** | **章节渲染顺序错**：`g13`（常见问题）排到第 **3** 位（`g0→g1→g13→g2→…`） | **用户可见**：左侧 Anchor 目录与右侧卡片按数组顺序渲染 ⇒ FAQ 章会插在「首页看板」与「客户资料」之间，违反 PRD §12.5.2（`g13` 在**末位**） | 内容源按**主题**分文件（`g13` 寄居 `common.ts`），聚合入口**按文件顺序**拼装 ⇒ 渲染顺序被文件分组绑架 | `content/index.ts` 聚合后**按 `g` 后数字显式排序**（`chapterSeq()`）⇒ **渲染顺序由 id 决定，与文件分组解耦** | **C1 新增 1.2b：断言数组顺序 = `g0→g13`**（原先只校验 id **集合**，防不住此类错）。已**负向自测**：移除 `sort` ⇒ C1 如实 FAIL 并给出期望/实际 |
| **D2** | **设计文档存在两套冲突的 `GuideBlock` 契约** | engineer-3 若照 §12.3.3 实现 ⇒ `tsc` 报错（内容源用 `items`，文档该处用 `paragraphs`/`steps`/`cautions`）；且照 §5.1 草案实现同理 | 阶段一**草案**（§5.1「分字段模型」+ §12.3.3 复述）与阶段三**现行模型**（统一 `items` 数组）**并存**，无作废标记 | §5 标题改为「**草案已作废 · 现行契约见 §12.6.3**」并加醒目提示；§12.3.3 加「**本小节接口块已作废**」提示；**保留草案仅作演进记录** | 内容源**只 `import type`**，运行时无法发现契约不符 ⇒ 靠**文档一致性**保证 ⇒ **C9②**（旧字段小节必须带作废标记） |
| **D3** | **§12.3.2 渲染行要求 `caution` → `<Alert type={level}>`**，但内容模型**无 `level` 字段** | engineer-3 无法决定 Alert 严重度 ⇒ 要么猜、要么编译报错 | 残留自阶段一 `GuideCaution { text; level? }` 模型 | 改为**统一 `type="warning"`** + 注明「内容模型不含逐条 level（PRD §12.5.2 未规定严重度）⇒ 渲染层不猜；若要分级须先改内容模型并重跑 C1~C8」 | `class-diagram.mermaid` 中**删除已不存在的 `GuideCaution` 类** + **删除重复定义的 `GuideDocument` 类**；**C9③**（渲染要求不得引用模型未提供的字段） |
| **D4** | **§12.3.8「唯一权威」校验表 + §12.3.11 实现要点表的 C3 行，仍写旧契约字段名（`steps`/`cautions`/`paragraphs`）且写「`blocks` 恰 3」** | **QA 若照 §12.3.8 实现校验，会与已交付脚本不一致**（脚本按 `items` 判、且明确「块数不要求恰为 3」）；且「恰 3」与**实际内容源矛盾** —— 实测 **14 章中 7 章恰为 3 块、其余 7 章为 5/7/9 块**（`g2` 9 块、`g0`/`g5`/`g9` 7 块、`g3`/`g6`/`g8` 5 块） | §12.4.3 要求「同章内按 `roles` 拆多个同 kind 块」⇒ **块数必然 > 3**（实测 `每章总块数 = 1 + 2 × 小节数`，14 章合计 **66 块**）；但阶段一「三段式 = 3 块」的旧心智残留在两处表格 | 两处 C3 行改写为「**kind 覆盖 `{what,how,caution}`**（每种至少 1 块；**块数不要求恰 3**）+ 每块 `items` 非空」 | 已被 **C9②** 捕获（写 `steps` 的小节无作废标记 ⇒ FAIL）；**C9③** 同理拦住 `level` |

> **D4 的判定依据**（避免我又一次「自己加结构」）：
> - **PRD §12.9 验收 46** 原文 = 「每章**至少**含 `what`/`how`/`caution` 三类块**各 1**」⇒ **「至少」而非「恰 3」**。
> - **实测块数公式**：每章 `总块数 = 1（what）+ 2 × 小节数`（每小节 1 个 how + 1 个 caution）⇒ 26 小节 ⇒ **66 块**（实测 `66` ✅）。
> - ⇒ **内容源是对的，文档两处表格是错的** —— 与 D1/D2/D3 同类，都是「文档落后于实现」。

**同步清理**：`class-diagram.mermaid` 移除 `GuideCaution`（无任何关系引用它）与重复的 `GuideDocument`；两份 mermaid 已用 mermaid@11 + jsdom 实跑校验通过。

#### 12.6.3d D5 · 「小节 id 不进运行时模型」的旧裁决已被事实取代（**PM §六 追问引出**）

> **PM 的追问**：PRD §12.6.1「每节固定结构 ① 是什么 ② 怎么做 ③ 注意什么」是**小节级**三段，而内容源里唯一那个 `what` 块是**章级**的（只承载「对应页面 / 对应接口清单」两行）⇒ **PRD 措辞会让实现者以为每个小节要 3 个块**。
>
> **这个追问是对的，且比我预想的更深** —— 我顺着它查下去，发现了一条**贯穿四层的矛盾链**：

| 层 | 说法 | 与实际是否一致 |
|:-:|---|:-:|
| ① 设计文档 §12.3.3 / §12.3.4（阶段一裁决） | 「**小节 id 不进运行时模型** ⇒ C1 只校验章节 id 即可（静态脚本无需校验其存在性）」 | ❌ **已过时** |
| ② 现行契约 §12.6.3（阶段三） | `GuideBlock` **已声明** `readonly sectionId?: string` | ✅ 事实 |
| ③ 内容源（阶段三已交付） | **实际携带 26 个** `sectionId`（每小节的 `how` + `caution` 共用同一 id） | ✅ 事实 |
| ④ PRD §12.13 C1（当前定稿） | 「**小节 id 满足 `^g\d{1,2}-s\d{1,2}$` 且全局唯一（26 个）**」+ V2.2 变更记录明写「**C1 小节 id 正则**」 | ✅ 事实 |

⇒ **① 是唯一的过期层，而它正是「脚本该不该校验小节 id」的依据** ⇒ 脚本据此**漏实现了 PRD 明文要求的 C1 一半**。

**已修**：
1. **C1 补上小节 id 校验**（1.2a，三条断言）：
   - 格式 `^g\d{1,2}-s\d{1,2}$`；
   - 恰 **26** 个不同 id（PRD V2.2 定稿数字，V2.0 的 27 已修正）；
   - **每个 id 恰被 2 个块引用**（该小节的 `how` + `caution`）⇒ 漏写其中一段会被抓住；
   - **同一 id 不得跨小节/章节复用**。
2. **§12.3.3 / §12.3.4 两处「小节 id 不进运行时模型」改为显式标注「该裁决已被阶段三事实取代」**，并指向 §12.6.3d。
3. **§12.3.8 / §12.3.11 的 C1 行**补上顺序与小节 id 口径。

**「全局唯一」的正确口径**（我第一次写错、被自己的断言抓住后修正）：**同一小节的 `how` 与 `caution` 共用同一个 `sectionId` 是正常形态**，不是重复 ⇒ 真正要防的是「一个 id 被两个不同小节复用」。

**负向自测（4/4 全部如实 FAIL，随后已还原）**：
```
① 小节 id 格式错（'g0-X1'）  ⇒ FAIL「小节 id 匹配 g\d{1,2}-s\d{1,2} / 实际 = 'g0-X1'」
② 删掉某小节的 caution 块      ⇒ FAIL「每个小节 id 恰被 2 个块引用 / 异常 = {'g0-s1': [('g0','how')]}」
③ 把 g2-s4 的 id 复用到 g2-s1  ⇒ FAIL「每个小节 id 恰被 2 个块引用 / 异常 = {'g2-s4': [('g2','caution')]}」
④ **两个小节的 id 对调**        ⇒ FAIL「每个 how 块后紧跟同 sectionId 的 caution 块 / how(g2-s4) 之后是 ('caution','g2-s1')」
```
> ④ 是 **D6 事故的产物**：原断言 ①~③ 对「对调」是盲的（出现次数不变）⇒ 补了「**成对邻接**」才抓住它。详见 §12.6.3f。

> **教训**：阶段一的裁决（「小节 id 不进运行时模型」）在阶段三**事实上被推翻**了 —— 因为内容源按小节落块时自然带上了 `sectionId`，契约也随之声明了它。**但那条裁决还留在设计文档里当依据，于是脚本「照裁决实现」就等于「照一条已过期的裁决实现」。**
> ⇒ **裁决是会过期的；引用裁决的下游代码也会跟着过期。** 这正是 D1~D4 的共同根因族：**「文档说 X」与「实际是 Y」之间没有交叉校验**。C1(1.2a/1.2b) 与 C9 就是这个交叉校验。

#### 12.6.3e `what` 块是**章级**（PM §六 的语义澄清，已确认内容源正确）

PM 指出 PRD §12.6.1 的三段式措辞与小节级语义有张力，**并建议在 PRD 补一句实现口径**（由 PM 落盘）。**我核实后确认内容源是对的**，依据三条：

| 依据 | 内容 |
|---|---|
| ① PRD §12.5「章节头部元信息」 | 明确含「**对应页面路径**、**对应接口清单**」⇒ 这两项**本就属于章级** |
| ② PRD P0-29 | 「**每章**必须标注对应**真实页面路径**与**真实接口**」⇒ 用「每章」而非「每节」 |
| ③ PRD §12.15 附录 E 的列结构 | 列头为「章节 \| 小节 id \| 归属角色 \| **步骤** \| **注意事项** \| 关联页面」—— **没有「是什么」列** ⇒ 附录 E 本身就不提供小节级「是什么」散文 |

⇒ **内容源的 `what` 块承载「对应页面 + 对应接口清单」，正好等于 §12.5 的章节头部元信息** —— 语义对得上，**不是 bug**。而 §12.4.3 要求的**块级角色差异**（同章内不同角色看到不同步骤）只能靠**多个同 `kind` 块**表达 ⇒ 「每节固定结构」在实现上必须落成「**小节级 `how`+`caution` + 章级 `what`**」。

**⇒ PM 建议补 PRD §12.6.1 的措辞我完全支持**，并建议把「实现口径」写成可判定的形式（而非描述性文字）：

> `how`/`caution` 为**小节级**各 1 块（按 §12.4.3 可同章内按 `roles` 拆多个同 `kind` 块）；`what` 为**章级 1 块**，承载「对应页面 + 对应接口清单」（即 §12.5 的章节头部元信息）。

**⇒ 对 engineer-3 的直接含义**（已私信）：**不要按「每节 3 块」实现**，也不要写死 `[0]/[1]/[2]` 取 what/how/caution。

#### 12.6.3f D6 · 我自己的负向自测**污染了内容源**（已修复 + 补了第 4 条守卫）

> **这一条是我自己的失误，如实记录** —— D1~D5 都是「文档落后于实现」，**D6 是「实现被我的测试改坏」**。

**经过**：为验证 C1 新增的「小节 id」断言，我做了负向自测 D —— 把 `g2-s1` 的 id 改成 `g2-s4`（制造「同一 id 被两个小节复用」）。测完**用一条 `str.replace(...)` 反向替换来还原**。

**问题**：反向替换**匹配到了错误的第一次出现** ⇒ 实际效果是**把 `g2-s1` 与 `g2-s4` 的 id 对调了**（而非还原）⇒ 内容源里 `g2-s1` 与 `g2-s4` 的 `how`/`caution` 块**错位**（步骤正文与所属小节不符）。

**怎么发现的**：**不是靠脚本**（脚本当时只查「出现 2 次」，对调后仍是 2 次 ⇒ 查不出），而是靠**独立的逐字保真复验**（把内容源的每条 `items` 回比 PRD 附录 E）⇒ **7 条差异**暴露。

**已修**：
1. **按行号精确还原**（`customer-pool.ts` 行 32 → `g2-s1`、行 92 → `g2-s4`）；
2. **逐字保真复验复跑**：`134 条逐条比对、差异 0` ✅；`26 小节 / 66 块` ✅；
3. **C1 新增第 4 条断言：配对邻接** —— 每个 `how` 块后**紧跟同 `sectionId` 的 `caution` 块**（实测 26 对全部满足）。
   ⇒ **这条能抓住对调**：对调后 `how(g2-s4)` 后面跟的是 `caution(g2-s1)` ⇒ 如实 FAIL。

**负向自测（4/4 全部如实 FAIL，随后已还原）**：
```
① 小节 id 格式错（'g0-X1'）      ⇒ FAIL「小节 id 匹配 g\d{1,2}-s\d{1,2}」
② 删掉某小节的 caution 块          ⇒ FAIL「每个小节 id 恰被 2 个块引用」
③ 复用 id 到别的小节                ⇒ FAIL「每个小节 id 恰被 2 个块引用」
④ **两个小节的 id 对调**            ⇒ FAIL「每个 how 块后紧跟同 sectionId 的 caution 块 / how(g2-s4) 之后是 ('caution','g2-s1')」
```

> **两条教训（比 D6 本身更值钱）**：
> 1. **「用一条反向 `replace` 还原测试改动」是不可靠的** —— 它按**出现顺序**匹配，不是按**改动位置**匹配 ⇒ 必须**按行号/唯一上下文还原**，或**先备份再还原**（本轮我备份了 `common.ts` 却忘了备份 `customer-pool.ts`，是侥幸没造成更大损失）。
> 2. **守卫的「强度」要匹配错误形态** —— 「每个 id 出现 2 次」这个断言**强度不够**：它对「对调」是盲的（次数不变）。**只有「相邻且同 id」这种带结构约束的断言才抓得住对调。** ⇒ 写断言时要问一句「**这个错误发生后，我这条断言的观测量会变吗？**」不会变 ⇒ 这条断言对该错误无效。
>
> **附带成果**：这条「先跑一遍独立保真复验」的做法，正是**把内容源当外部产物验收**的思路 —— 它在两次中各抓到一个问题（第一次是 PM 的假通过、第二次是我的对调）⇒ **它比任何单条内部断言都更可靠，建议 QA 保留为独立校验项。**

#### 12.6.3c C9 · 文档-内容源契约一致性检查（**G2/G3 机器化**，架构师已交付）

> **PM 提议**：G2（契约一致）+ G3（渲染契约自洽）是否也机器化。**我的答复：加** —— 且在勘察作用域的那一刻，**C9 立刻抓出了 D4**（正是它要防的那类错）⇒ 这本身是「该加」的实证。

| 子项 | 断言 | 防的是 |
|---|---|---|
| **C9①** | 现行契约小节（§12.6.3）声明的 `GuideBlock`/`GuideChapter` 字段集 **⊇ 内容源实际使用字段集**（从 Node 求值结果取 key，**真实语义**而非正则猜） | D2 类：文档少声明字段 ⇒ engineer-3 照此实现 `tsc` 报错 |
| **C9②** | 含旧契约字段名（`paragraphs`/`steps`/`cautions`/`GuideStep`/`GuideCaution`/`GuideImage`）的小节 **必须带作废/取代标记** | D2/D4 类：旧草案被误当现行契约 |
| **C9③** | 渲染要求小节（§12.3.2）中 `={字段}` 绑定的字段 **⊆ 内容模型字段集** | D3 类：渲染层要求不存在的字段 |
| **C9④** | **PRD 附录 C 的 C1~C8 行**：不得引用旧契约字段名；且 **C1 行必须含「小节 id / 26 / 邻接」** | **第三个来源漂移**：附录 C 是「脚本的权威定义」，设计文档是「实现的权威定义」—— 两者**彼此不会互相发现**漂移（各说各话、文档彼此自洽）⇒ 必须把 PRD 一并拉进交叉校验 |
| **C9⑤** | **设计文档的 2 处 C1 行**（§12.3.8 校验表 + §12.3.11 实现要点表）也必须含全部 **4 条**小节 id 子判定 | **三方口径漂移**：本轮实测发现这两处**只列 3 条、漏了「成对邻接」**，而 PRD 与脚本都有 4 条 ⇒ 补此断言防再漂 |
| **C9⑥** | **版本号单一来源**：脚本里除 `VERIFIER_VERSION` 常量与演进说明外，不得再出现其他 `vN.M` 字样 | **守卫自身状态漂移**：PM 实测发现「脚本体 v1.2、抬头与落款仍 v1.0」⇒ 版本号是可追溯凭据（负向自测记录、断言变更历史都挂在版本上），必须单一来源 |

> **C9④ 的必要性**（本轮新增）：PM 已把 PRD 附录 C 的 C1/C3 行改对（附录 C C3 行 + §12.6.1 实现口径行 + 新增 §12.13c）。**但当时 C9 只扫设计文档** ⇒ 若日后有人把附录 C 的 C3 行写回旧字段名，**脚本查不出**。⇒ 补 C9④ 后，「设计文档 / PRD 附录 C / 内容源」三者形成**闭环交叉校验**。

**判定方向刻意只取单向**（`声明 ⊇ 实际使用`）：文档多声明一个可选字段不算错，反向判定会误报。

**负向自测（9/9 全部如实 FAIL，随后已还原）**：
```
① 去掉 §5.1 作废标记     ⇒ FAIL「含旧字段 GuideCaution/GuideImage/GuideStep/cautions/paragraphs/steps 但无作废标记」
② 契约删掉 sectionId      ⇒ FAIL「GuideBlock 声明字段 ⊇ 内容源实际使用字段 / 缺少 = ['sectionId']」
③ 渲染行改回 type={level} ⇒ FAIL「渲染行引用了模型未提供的字段 `level`」
④ PRD 附录C 的 C3 行写回旧字段名 ⇒ FAIL「PRD 附录 C 判定行不引用旧契约字段名 / C3 行含旧字段 ['paragraphs','steps']」
⑤ PRD 附录C 的 C1 行删掉「邻接」   ⇒ FAIL「PRD 附录 C 的 C1 行含「成对邻接断言」（与脚本 C1 1.2a 一致）」
⑥ 设计文档 §12.3.11 的 C1 行删掉「邻接」 ⇒ FAIL「设计文档 C1 行含「成对邻接断言」（与脚本 C1 1.2a、PRD 附录 C 一致）」
⑦ 报告落款硬编码 v1.0（而非引用常量） ⇒ FAIL「版本号只有 VERIFIER_VERSION 一处来源 / 硬编码版本号 = [(1294, ...)]」
⑧ **同一行既引用常量又手写版本号**（`f"... {VERIFIER_VERSION} (v1.0)"`） ⇒ FAIL（同上）
   ⇒ **⑧ 是修复 C9⑥ 时发现的漏洞**：原先的豁免规则是「整行含 VERIFIER_VERSION 即豁免」
     ⇒ 这种行会**整行被跳过** ⇒ 硬编码溜过去。已改为「剔掉常量引用后，该行不得再有版本号」。
⑨ （负向自测 ①~⑨ 全部已还原，内容源与文档均已复验完好）
```

**实跑**：`TOTAL=9 PASS=8 FAIL=1 SKIP=0`（C8 因 engineer-3 未提交 `/guide` 路由而如实 FAIL）。

#### 12.6.3g C10 · 内容源 ↔ 上游 PRD 附录 E 逐字一致（**常驻化 · PM 裁决**，架构师已交付）

> **PM 裁决**（回应我上一轮「是否常驻化」的请示）：**做（C10）**，**单向**（上游 PRD → 下游内容源）、**逐字全量**、**不降级 WARN**、**不退化只校验条数**。
> **⇒ 脚本 v1.4**（C1~C9 断言逻辑不变）。

**裁决要点与落地**：

| 裁决项 | 落地 |
|---|---|
| **单向**（不做双向对称校验） | 内容源 ← PRD 附录 E。**不做反向** —— 双向会放过「两边都错但彼此一致」，而那正是 R1 要防的 |
| **逐字全量** | 步骤 + 注意事项**逐条**比对（134 条）；失败信息含 **PRD 行号 + sectionId + 两侧原文**，可直接照着改 |
| **不降级 WARN** | WARN 会被忽略 ⇒ 守卫要么拦要么没有（D1~D6 全部是「当时看起来没问题」才漏过去的） |
| **不退化只校验条数** | 条数不变 ≠ 内容一致 —— **D6 的 id 对调就是条数不变**，结构校验对它完全无效 |

**⇒ 语义更正（我上一轮的前提也据此修正）**：我原以为「PRD 改了会让 C10 变红」是**顾虑**，实则**方向反了** —— PRD §12.15 自述为「**阶段二落地输入**」⇒ 附录 E 是内容源的**上游**，不是并列的第三份事实 ⇒ **正确语义是「上游改了，下游必须同步」**，上游改而下游没同步**就该 FAIL**。

**解析规则由实测确定**（PM 明确要求「不要假设」）—— 详见 §12.3.11 的规则表；**两个实测踩到的坑**：
1. **定位表头不能按「整行包含」** —— §12.6.1 的「实现口径（块级落法）」行整行也含「小节 id / 步骤 / 注意事项」⇒ 会误判成附录 E 表头 ⇒ **必须按列位置判定**；
2. **步骤分隔符不能按 `→` 朴素切分** —— `g3-s1` 含**括号内的 `→`** ⇒ 会把 3 步切成 4 步 ⇒ **必须是「`→` 且其后紧跟下一个编号」**。

**⇒ 规则正确性由「零差异」自证**：按上述规则解析 PRD，**134 条逐条比对、0 差异** ⇒ 规则完全复现内容源（不靠假设）。

##### C10 的边界情形覆盖（**空值不会被静默跳过** —— PM 提问引出的实测）

| 情形 | 注入 | 实测结果 |
|:-:|---|---|
| **A** | 某行「**注意事项**」格被清空 | ✅ **FAIL**「条数不同 PRD=0 内容源=2（**上游该格为空** ⇒ 内容被删了）」 |
| **B** | 某行「**小节 id**」格被清空（该行解析不出） | ✅ **FAIL**「内容源多出 = ['g0-s1']」—— **由小节集合比对兜住**，不是被跳过 |
| **C** | 某行「**步骤**」格被清空 | ✅ **FAIL**「条数不同 PRD=0 内容源=3（上游该格为空）」 |
| **D** | 某行**整行内容**被清空（保留 id 与表格结构） | ✅ **FAIL**（逐条比对报出空值差异） |

**⇒ 实现要点**：**空格 ⇒ 该格无条目（返回 `[]`），不是「一条空内容」**。
若把空格解析成一条空串，条目数会变成 1 ⇒ 失败信息会**误导成「差一条」**而非「**上游内容被清空**」，修的人会往错的方向查。

**⇒ 四类情形全部 FAIL、**无一被静默跳过** —— 这正是 PM 关心的「行数不变但内容为空」那类错误（D6 同族）。

**负向自测（3/3 全部如实 FAIL，随后已还原）**：
```
① 改内容源一个词（下游漂移）    ⇒ FAIL「PRD 附录 E 行1321 · g0-s1 · caution：第 1 条不同 / PRD = 账号停用或口令错返回40101 / 内容源 = 账号停用或密码错返回40101」
② 改 PRD 一个词、不动内容源（上游漂移） ⇒ FAIL「PRD 附录 E 行1322 · g0-s2 · caution：第 1 条不同 / PRD = 菜单项数随角色而异 / 内容源 = 菜单项数随角色不同」
③ PRD 新增一个小节、内容源未同步  ⇒ FAIL「内容源缺少 = ['g0-s4'] / PRD 附录 E 小节数 = 27；内容源小节数 = 26」
```
> ② 正是**验证「单向」语义正确性**的那一例（上游动了、下游没动 ⇒ 必须拦）；① 则是下游单方面漂移 ⇒ 同样必须拦。

**实跑**：`TOTAL=10 PASS=9 FAIL=1 SKIP=0`（C8 因 engineer-3 未提交 `/guide` 路由而如实 FAIL）。

**本轮修复后的实跑**：
```
[PASS] C1~C7 全绿；[FAIL] C8（仅剩「ROUTE_META 中 /guide 条目 = 0 条」⇒ engineer-3 未提交，如实 FAIL）
TOTAL=8 PASS=7 FAIL=1 SKIP=0
内容源逐字保真复验：26 小节 / 80 步骤 / 54 注意事项 / **134 条逐条比对、差异 0**
```

> **方法论沉淀**：PM 的复核覆盖了「**内容是否与 PRD 一致**」，但没覆盖「**内容源自身的聚合顺序**」与「**设计文档与内容源的契约一致性**」—— 这两类正是 D1/D2/D3。⇒ **交付物不能只被「按需求核对」验收，还要被「按交付物自身的一致性」验收。**


#### 12.6.4 阶段二结论的实测/推断分界

| 结论 | 性质 |
|---|---|
| socket.io 真实 path = `/socket.io`（`/ws/` 不是端点） | **主理人生产实测** |
| 客户端默认命名空间收不到 `/km` 事件、拼 `/km` 后可收到 | **架构师本地实测**（`socket.io@4.8.x` + `socket.io-client@4.8.x` 最小复现，§12.2.1） |
| socket.io-client 命名空间由 URL path 段决定、`opts.path` 只管 engine.io 传输路径 | **架构师实读** `socket.io-client/build/cjs/url.js`、`index.js:27,46` |
| A 路径可同步解出 role（字段集与生产一致） | **主理人生产实测** + **架构师本地同构复现** |
| `roleAllows` / `ROLE_PERMISSION_SUPERSET` 语义 | **架构师实读** `packages/shared/src/enums/role.enum.ts:19-34` |
| 12 条路由的 `requiredRole` 与页面内/后端写权限门槛 | **架构师实读**（§2 逐条表） |
| E1~E5 五条「实现与预期不一致」 | **架构师实读复核，PM 说法成立**（`template.service.ts:228-229`、`customers/index.tsx:274-285` + `customer.controller.ts:44-45`、`customer.controller.ts:57-64` 无 `@RequireRoles`、`tags/index.tsx:52`、全仓 `RATE_LIMITED` 仅在 `biz-exception.filter.ts:31`） |
| `g13` 引用的 18 个错误码均存在于 `shared` | **架构师实读** `packages/shared/src/errors/error-codes.ts:10-63` |
| `toRole()` 降级口径可复用 | **架构师实读** `apps/admin/src/stores/auth.ts:64-69` |
| **「#67 与指南页完全无耦合」** | **设计判断**（非实测）——依据是两者不共享文件、指南页有独立 JWT 兜底 |
| **「A 路径下 token 被篡改最多导致前端显示错乱，无法获得数据或写权限」** | **推断**（依据：授权全在后端 `@RequireRoles` + `DataScopeInterceptor`；前端无验签能力） |
| 水平菜单第 13 项是否溢出 | **未实测**（阶段二需 QA 用真实浏览器在 1280/1440 复核） |
