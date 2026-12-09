# 客脉 KeiMai CRM

> 客户关系管理系统：Web 管理后台 + 业务员 Android APP + 完全自建服务端。
> 核心能力：有效通话自动判定与按人绩效结算、未成交客户即时回流、话术模板分层与离职代管移交。

| 项 | 内容 |
|---|---|
| 当前版本 | V2.1 |
| 本轮交付 | **后台管理 + API + 数据库核心业务闭环（B1~B6）已完成**；**第一期轻量单机版编排（P1）已完成** |
| 项目形态 | pnpm + Turborepo TypeScript monorepo + 独立 Kotlin Android 工程 |
| 当前部署形态 | **第一期：2 核 4 GB、8 服务全单实例、无监控**（多实例第二期、监控第三期） |
| 验收结论 | 静态与单元层面通过（139 测试全绿、verify_m1 FAIL=0）；**运行层部署待实测** |
| 最近更新 | 2026-12-04 |

---

## 1. 目录结构

| 路径 | 说明 |
|---|---|
| `packages/shared/` | 三端共享契约：枚举、错误码、事件目录、Zod DTO、JSON Schema、纯函数工具 |
| `apps/api/` | NestJS 10 服务端：14 个业务模块 + common 公共骨架 + 迁移 SQL |
| `apps/admin/` | React 18 + Antd 5 + Tailwind（关闭 Preflight）管理后台，13 个页面 |
| `mobile/` | 纯 Kotlin + Jetpack Compose Android 工程（**本轮未开发，见 §5.1**） |
| `deploy/` | 自建部署编排：MySQL 备份/恢复、Nginx、Prometheus、initdb 迁移与复制链路 |
| `docs/` | PRD、技术文档、MVP、排期、系统设计、部署选型 |
| `tests/` | 静态契约与容器验证脚本、验收报告 |
| `distribution/` | MDM 策略与员工隐私政策 |

---

## 2. 已实现功能清单

### 2.1 服务端（apps/api，14 个业务模块 + common 公共骨架）

| 模块 | 已实现能力 |
|---|---|
| `common` | 统一响应 `{code,message,data}`、业务异常过滤、JWT/角色 Guard、DataScope 三角色拦截、幂等拦截、AES-256-GCM + HMAC 盲索引、Redis Pub/Sub 事件总线、Redis 锁、MinIO 存储 |
| `auth` / `user` | 三角色登录（argon2id）、token 刷新、nonce、用户管理、停用触发 `account.disabled` 事件、操作日志只读查询（`GET /logs`，三角色数据范围） |
| `customer` | 客户导入（手机号盲索引查重）、脱敏列表/详情（明文仅 ADMIN 且记日志）、分配/回收/抢领（乐观锁并发安全）、轨迹查询 |
| `pool` / `return` | 公共池查询（系统标签置顶）、**单次无效触达即回流**、24h 冷却仅约束来源业务员、回流记录与无效触达留痕 |
| `tag` / `follow-up` | 标签字典 CRUD、系统标签只读（写拒绝 42204）、业务标签 1~5 带值、跟进强校验（小结≥10 字/意向必填/`uk_call` 幂等）、待补录拦截 |
| `threshold` / `call` | **L3 客户级 > L2 全局 > L1 出厂 30 秒**阈值求值、配置变更审计、callToken 快照签发、服务端权威复核（40914）、29/30/31 临界判定、`is_valid` 入账一次固化、IVR/网络异常排除 |
| `performance` / `dashboard` | 三级目标解析（USER 显式月 > USER 日×22 > GLOBAL 月）、双算例结算（7575.76 / 9090.91）、封顶 10000、DRAFT→CONFIRMED→PAID 不可逆、11 项看板实时现算、J-01/J-02 幂等定时任务 |
| `websocket` / `scheduler` | Redis `km:events` → Socket.IO 扇出、每月 1 日结算单与每日看板快照任务 |
| `template` | 全局单一公共库、每类系统默认行、私有模板隔离（不穿透所辖）、附件魔数双校验、四变量只作用文本、**离职私有模板移交 ADMIN 代管 + 三处置二次确认双写零删除** |

### 2.2 后台管理（apps/admin，13 个页面）

登录、客户资料、公共池、任务、标签字典、沟通记录、首页看板、绩效规则、结算单、公共模板库、我的模板、离职代管、操作日志。
配套：axios 客户端统一解包、zustand 认证状态、RBAC 路由守卫（按 `ROLE_PERMISSION_SUPERSET`）、Antd 菜单按角色过滤、WebSocket 事件驱动刷新（**全仓零 `setInterval`**）。

### 2.3 数据库与部署

**第一期（当前）**：MySQL 8 ×1（binlog/GTID 已预开，为第二期复制铺路）、Redis 7 ×1（直连，AOF）、MinIO ×1（4 bucket）、api ×1 / ws ×1 / scheduler ×1、Nginx 唯一 443 暴露面；共 **8 个服务 / 3 数据卷 / 7 常驻容器**，设 memory limits 合计约 1.98 GB（最坏 ≈2.6 GB < 4 GB）。无监控三件套、无主从/Sentinel/双副本。
**第二期（规划）**：MySQL 一主两从 + Redis Sentinel + MinIO 双副本 + 双 API/WS，用 `docker-compose.cluster.yml` override 切换。
**第三期（规划）**：Prometheus + Grafana + Alertmanager，用 `docker-compose.monitor.yml` override 叠加。

- 37 张表（36 业务 + 1 迁移台账），V1.0 基线脚本 + V2.1 增量 SOURCE 编排，fail-closed 健康检查（37 表 + 台账 11 行硬闸门保留）。
- 三个连接配置以 `DEPLOY_MODE=single|cluster` 双轨：single 直连（无 slaves/sentinels），cluster 保留原高可用形态；函数签名与业务调用点零改动。
- 实测（高可用拓扑时期）：主库 37 表 / 台账 11 行，两从库复制双 Yes、延迟 0、`Get_Source_public_key=1`。第一期单实例容器侧待 Docker 引擎恢复后复验。

---

## 3. 环境与启动

```bash
# 环境：Node 22、pnpm 9；服务端 MySQL 8 / Redis 7 / MinIO / Nginx
cp .env.example .env          # 填写所有 CHANGE_ME，TZ=Asia/Shanghai 勿改
pnpm install
pnpm typecheck && pnpm lint && pnpm test && pnpm build

docker compose up -d          # 仅 Nginx 暴露 443，其余内网
```

设计基线：全局 `Asia/Shanghai`；DB 存 `DATETIME(3)` 墙钟，API 传输 ISO 8601 `+08:00`；三角色 `ADMIN ⊇ SUPERVISOR ⊇ SALES`；全库零物理外键；V1.0 `verification_record`/`task` 零 ALTER；客户端零轮询。

---

## 4. 验证状态

| 层 | 结果 |
|---|---|
| 后端单测 | **16 文件 / 128 测试全绿**（`pnpm --filter @keimai/api test`） |
| 全仓门禁 | shared build / api+admin typecheck / admin build / prettier / eslint 全部 EXITCODE=0 |
| 独立 QA 验收 | **14 PASS / 0 FAIL / 2 BLOCKED**，`ROUTE: NoOne`（报告：`tests/B6_acceptance_report.md`） |
| 2 项 BLOCKED | 均为环境限制：沙箱 bulk-delete 守卫拦截 `nest build` 清 dist、本机 Docker 引擎停机 |
| 已知风险 | 前端测试 0 用例（仅构建级验证）、无 E2E、目标服务器未实测部署 |

> 注：`nest build` 清理 dist（>50 文件）会触发本机沙箱 safe-delete 守卫；产物 `apps/api/dist/main.js` 已存在且 `node --check` 通过。在非沙箱服务器环境可正常构建。

---

## 5. 剩余待开发任务

### 5.1 业务员 APP（mobile，本轮明确暂停，下轮开发）

- Gradle 骨架已就绪，但**业务代码尚未开发**：通话采集（CallLog 时长、`Bundle QUERY_ARG_LIMIT`）、callToken 快照上报、离线补传队列、公共池/抢领/回流展示、强制打标红点、话术模板学习中心、复制面板五档。
- 对应排期 T-12 / T-13 / T-14 / T-17 端侧段 / T-19 端侧段；需真机矩阵 ≥4 机型验证。

### 5.2 本轮明确 Out-of-Scope 的功能（后续迭代）

| 功能 | 现状 |
|---|---|
| 双类导出（Excel/CSV、脱敏白名单、水印、24h 失效链接） | 表 `export_*` 已建、白名单与错误码已在 shared 固化，**无 API 接口与后台页面**；补模块需接上 `assertExportFieldsSafe`（当前无调用点，42203 形同虚设） |
| 低置信度通话复核 | `call_review` 表已建；当前 `review_status=PENDING` 保守不计绩效，**无复核接口与 UI** |
| 呼入待认领 | `unclaimed_call` 表已建；无 APP 上报样本，**无认领流程**（呼入未命中落排除队列） |
| 话术模板收藏 / 私有访问例外 | `tpl_favorite` / `tpl_private_access_grant` 表已建、默认关闭，**无接口** |
| 超限工单 | `manual_ticket` 表保留但 R-B 口径已取消，**零写入零入口** |

### 5.3 上线前必须补齐（运行层）

1. 恢复 Docker 后按第一期单实例拓扑启动（`docker compose up -d`，8 服务），验证 37 表 + 台账 11 行硬闸门、api/ws/scheduler 健康、nginx 443 可达（若 nginx 起不来先核 compose 挂的是否为 `nginx.single.conf`）。
2. 端到端冒烟（登录→客户脱敏→抢领→判定→结算→模板私有→/logs 三角色）；100 并发抢领仍仅 1 人成功（Redis 锁单实例仍工作）。
3. 非沙箱环境跑一次 `api build`，确认 `dist/main.js` 存在且 `node dist/main.js` 可启动。
4. 补前端最小自动化测试（登录校验、RBAC 菜单、13 路由可达性）——当前 0 用例。
5. 目标服务器部署演练（443/TLS、admin dist 挂载、.env 注入）；**MinIO 单副本无冗余**，磁盘故障即丢附件，需备份脚本定时镜像并签字接受该风险。

---

## 6. 关键文档

| 文档 | 用途 |
|---|---|
| `docs/MVP文档.md` | MVP 范围与验收标准 |
| `docs/产品需求_增量V2.0.md` / `docs/技术文档_增量V2.1.md` | 业务规则 R-1~R-62、架构与 §16 部署编排 |
| `docs/系统设计_核心业务闭环.md` | B1~B6 施工蓝图、In/Out-Scope、门禁 |
| `docs/部署选型与配置建议.md` | 服务器容量评估与配置建议 |
| `docs/项目任务排期.md` | T-01~T-20 全量排期 |
| `tests/B6_acceptance_report.md` | 本轮独立验收报告与剩余风险 |
