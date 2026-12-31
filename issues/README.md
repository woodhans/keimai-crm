# CRM 缺陷台账

记录本地容器验证（2026-12-09）中确认、尚未修复的问题。每条一个文件，编号即文件名前缀。

| ID | 标题 | 级别 | 状态 | 主要位置 |
|---|---|---|---|---|
| 001 | nginx 缓存上游 IP，重建 api 后 502 | 中 | OPEN | `deploy/nginx/nginx.single.conf` |
| 002 | 三个进程各自执行定时任务 | 中 | OPEN | `apps/api/src/app.module.ts`、`modules/scheduler/*` |
| 003 | 通话上报的 checksum / phoneHash 未校验 | 高（安全） | OPEN | `apps/api/src/modules/call/call-report.service.ts` |
| 004 | 回收后 24h 冷却记在操作人而非原归属业务员 | 低 | OPEN | `apps/api/src/modules/customer/customer.service.ts:302` |
| 005 | 主管可查看非所辖业务员的通话 | 中 | **CLOSED**（2026-12-15 / CH-38） | `apps/api/src/modules/call/call-report.service.ts` |
| 006 | 快照 issuedAt 逐字比对是脆弱契约（端侧时间类型会偶发 40914） | 中 | **CLOSED**（2026-12-15 / CH-38） | `apps/api/src/modules/call/call-report.service.ts::snapshotMatches()` |
| 007 | 通话列表把 checksum / dedupKey / phoneHash 一并返回客户端 | 低 | **CLOSED**（2026-12-15 / CH-38） | `apps/api/src/modules/call/call-report.service.ts::list()` |
| 008 | `verify_android_build.py` 的 mtime 取证基线已过期（本轮 `app/build.gradle.kts` 亦触发） | 低（流程） | OPEN（待 QA 裁决） | `tests/verify_android_build.py` |
| 009 | 后台缺少业务员 / 业务主管管理页面（新增账号只能改库） | 中（功能缺口） | **已解决**（2026-12-10 / CH-26） | `apps/admin/src/pages/users`、`apps/api/src/modules/user/user.controller.ts` |
| 010 | APP 我的客户多号码呼叫按钮拆分与通话备注 | 中（功能缺口） | **CLOSED**（2026-12-15 / CH-39） | `mobile/.../CustomerDetailScreen.kt`、`apps/api/src/modules/call/*` |
| 011 | APP 公共池筛选条件与 PC 后台对齐 | 低（一致性） | **CLOSED**（2026-12-15 / CH-39） | `mobile/.../CustomersScreen.kt`、`apps/admin/src/pages/pool/index.tsx` |
| 012 | 通话记录支持继续拨打与备注留存 | 高（业务闭环） | **CLOSED**（2026-12-15 / CH-39） | `mobile/.../CallRecordsScreen.kt`、`apps/api/src/modules/call/call-report.service.ts` |
| 013 | WebSocket 连接鉴权缺失 | 中（安全） | **CLOSED**（2026-12-26 / CH-52） | `apps/api/src/common/guards/jwt-auth.guard.ts`、`apps/api/src/modules/websocket/events.gateway.ts` |
| 014 | 复跑 C1~C8 全量校验并回传结果 | 中（流程） | OPEN | `tests/verify_m1.py`、`tests/verify_m1_runtime.py` |
| 015 | APP 缺少「有效沟通登记」入口 | 中（PRD 未落地） | **CLOSED**（2026-12-16 / CH-40） | `mobile/.../feature/followup/`、`ReportUploadWorker.kt` |
| 016 | APP 呼叫报 42201「提交数据不合法」（显式 null 字段被 zod 拒绝） | 高（阻塞拨号） | **CLOSED**（2026-12-25 / CH-47） | `apps/api/src/modules/call/call.dto.ts`、`mobile/.../data/repo/CallRepository.kt` |
| 017 | 需求 5（二期）：PC 点击呼叫 → 同账号 APP 自动拨号（多号码弹窗选号） | 中（跨端联动） | OPEN（二期，已评估） | `issues/017-pc-call-to-app-auto-dial.md`、`docs/跨端联动方案评估_需求4与5.md` |
| 018 | CH-55~CH-64 线上问题修复汇总（上报链路、默认地址、明文、导入、主管通话范围等 10 项） | 高（线上闭环） | **CLOSED**（2026-12-26~30 / CH-55~CH-64） | `issues/018-ch55-to-ch64-fixes.md`、`docs/更新记录.md` V1.21 |
| 019 | 超过 30 秒通话仍被标注无效（公共池客户归属拦截） | 高（业务核心） | **CLOSED**（2026-12-31 / CH-65） | `issues/019-over-30s-call-invalid.md`、`apps/api/src/modules/call/call-judge.domain.ts` |
| 020 | APP 拨号导致所有在线 PC 账号都跳转详情 | 高（跨端串号） | **CLOSED**（2026-12-31 / CH-66） | `issues/020-call-dialing-broadcast.md`、`apps/api/src/modules/websocket/events.gateway.ts` |
| 021 | APP / PC 登录后令牌仍失效、PC 缺记住账号密码 | 高（登录态） | **CLOSED**（2026-12-31 / CH-67） | `issues/021-persistent-login.md`、`apps/admin/src/api/client.ts`、`mobile/.../ApiCall.kt` |
| 022 | 管理员 PC 仍被拨号事件跳转详情（admin 手机同账号拨号） | 高（跨端串号） | **CLOSED**（2026-12-31 / CH-68） | `issues/022-admin-pc-call-redirect.md`、`apps/api/src/modules/call/call-token.service.ts`、`apps/admin/src/hooks/useCallDialingRedirect.ts` |

已修复（同日，见 `tests/local_runtime_validation.md`）：

| 标题 | 修复位置 |
|---|---|
| `performance_rule.scopeType` 缺列名映射，绩效接口 500 | `performance.entity.ts` |
| 登出 / refresh 旋转后令牌不失效（黑名单双实例 + refresh 未自查） | `common/guards/token-blacklist.ts`、`auth.service.ts` |
| `/health` 双层响应信封 | `app.module.ts` HealthController |
| 构建上下文含 `node_modules` 与 `.env` | 新增 `.dockerignore` |
| 冒烟脚本 `issuedAt` 经 PowerShell DateTime 往返丢毫秒尾随零，导致 40914 假失败；「篡改快照」用例因 token 与 issuedAt 错配而恒真 | `tests/local_smoke.ps1`（新增 `-Raw` 与 `Raw-Field`，`Build-Report` 显式传 `IssuedAt/SnapshotSec/Level`） |
| 端侧 3 处 Kotlin 编译错误（reified 序列化重载、`ApiEnvelope<JsonElement?>` 不满足 `T : Any`、`MessageBox` 尾随 lambda 绑到 `modifier`） | `SessionRefresher.kt`、`AuthRepository.kt`、`CustomerDetailScreen.kt` |

复现环境：`docker compose up -d`，入口 `http://127.0.0.1:8443`，测试账号见 `tests/local_runtime_validation.md` §6。
