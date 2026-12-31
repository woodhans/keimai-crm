# 018 · CH-55~CH-64 线上问题修复汇总（2026-12-26 ~ 2026-12-30）

> 本条目把 `docs/更新记录.md` V1.12~V1.21 对应的全部线上修复按「问题 → 根因 → 修复 → 验证」归档，便于回溯。所有项均已部署生产并验证通过。

| 变更号 | 日期 | 问题 | 根因 | 修复要点 | 关键产物 / 版本 |
|---|---|---|---|---|---|
| CH-55 | 2026-12-26 | 沟通记录只有 3 条测试数据，真实拨打无记录 | ① APP 唯一上传通道是 WorkManager 后台 Worker，`KEEP` 策略卡住/ROM 省电限制；② `callReportSchema.customerId` 必填，而 `stripNullFields()` 剥掉手动拨号 `customerId:null` → 42201 | 新增 `ReportUploader` 前台直传优先、WorkManager 兜底；`APPEND_OR_REPLACE`；`MainActivity.onResume`/`AppViewModel.init` 主动补传；`customerId` 改 `.nullable().optional().default(null)` | `keimai/api:2.12.0`、build13 APK |
| CH-56 | 2026-12-28 | ① APP 拨号 PC 跳客户资料；② 详情缺沟通记录；③ 登录偶发失效；④ 通话录音入库 | PC 跳转目标写死 `/customers?open=`；详情无沟通记录组件；refresh 7d 且 40101 自动清会话 | 跳转改 `/pool?open=`；共用 `CustomerDetailDrawer` 增 `CustomerCommunicationRecords` + `RecordingPlayerButton`；`JWT_REFRESH_TTL=365d` + APP 主动续期与记住凭据；`call_recording` LONGBLOB + `POST/GET /calls/:id/recording` + `CallRecordingManager` | `keimai/api:2.13.0`、build14 APK、`V2.5__call_recording.sql` |
| CH-57 | 2026-12-29 | 沟通记录全 0 秒且无有效数据；公共池筛选页码丢失；备注不可编辑 | `callLog.observe` 在拨号瞬间读到 0 秒初始 CallLog 行即 `resolve()`+`cleanup()`，截断真实通话与录音（录音实测 3~38 秒） | `CallLogReader` 优先 `duration>0` 行；`onCallLogChanged` 守卫 + 2s 轮询 `startWatchLoop` + 录音时长作第三源；抽 `CallCollectDecider`；`POST /customers/:id/remark` + 详情编辑弹窗；`poolState.ts` sessionStorage 记忆筛选与页码 | `keimai/api:2.14.0`、build15 APK、`V2.6__unlimited_customer_remark.sql` |
| CH-58 | 2026-12-29 | APP 默认地址写成 `http://10.0.2.2:8443`；线上客户资料清空 | debug buildConfigField 硬编码本地回环；用户确认清空客户与关联业务数据 | `defaultApiBaseUrl` 统一 `https://www.chlszkj.com/api/v1`（debug/release 共用）；`tests/verify_app_default_base_url.py` 接入 CI；全库备份 `/root/keimai_backup_20261229_142540.sql.gz` 后事务清空 `customer`(10874) 等 | build16 APK |
| CH-59 | 2026-12-29 | 公共池列表仍显示 `****`；备注 128 字限制 | 只改了 `/customers/pool`，但 PC 列表实际请求 `GET /api/v1/pool`；`customer.remark` 为 `varchar(128)` | `/pool` 四字段统一明文；前端 `poolPhoneLines()` 过滤任何含 `*` 串；`remark` 改 `LONGTEXT` 并移除全部长度校验与截断 | `keimai/api:2.15.0`、前端 `index-ByNygzPh.js` |
| CH-60 | 2026-12-29 | 公共池列表手机号变 `—`（详情正常） | PC 公共池走 `PoolController/PoolService`，CH-59 改的是 `CustomerService.pool()`；`/pool` 无明文字段 | `PoolController.list` 注入 `@CurrentUser()`，`PoolService` 注入 `AesGcmService` 解密 `phoneEnc`，四字段全明文 | `keimai/api:2.15.1`、前端 `index-sxRBxIqb.js` |
| CH-61 | 2026-12-29 | 企查查 3206 行 Excel 导入报 50001 | 第 286 行「有效手机号」71 字符 > `phone.max(64)`；`customerImportSchema.parse()` 抛 ZodError 被兜底成 50001 | `phone` 去 `.max()`；`phone_enc` → `VARBINARY(2048)`、`phone_mask` → `TEXT`；`BizExceptionFilter` 对 ZodError 返回 42201 + 明细日志 | `keimai/api:2.16.0`、`V2.7__unlimited_import_phone.sql` |
| CH-62 | 2026-12-29 | 导入无遮罩、15s 超时、行数上限 | `api` 全局 15s、nginx `/api/` 60s、`rows.max(10000)` | `<Spin fullscreen>` 全屏遮罩 + 禁用按钮；`apiPostLong()` 5 分钟 + nginx 精确路由 3600s；`rows` 去上限 | `keimai/api:2.16.1`、前端 `index-JnlrV4Cy.js` |
| CH-63 | 2026-12-29 | 接口有数据但客户资料页空白 | CH-62 把整页包进 `<Spin fullscreen>`；antd fullscreen 分支忽略 `children` | Spin 改自闭合与页面并列；新增 `importOverlay.spec.ts` 回归 | 前端 `index-C3dZ_Xmk.js` |
| CH-64 | 2026-12-30 | APP 通话记录页空白、主管本人录音上传 40302 | `CallReportService.scopedQuery()`/`assertRowScope()` 对 SUPERVISOR 只含下属 `[4,5,13]`，漏掉主管本人；通话已入库但 `GET /calls` 返回空 | 两处改为 `[user.id, ...supervisedSalesIds(user.id)]`，新增回归单测 | `keimai/api:2.16.2` |

## 累计生产状态（截至 CH-64）
- API 镜像：`keimai/api:2.16.2`；后台前端：`index-C3dZ_Xmk.js`；APP：`versionCode=16`（`deliverables/km-crm-v2.1.0-build16-prod-baseurl.apk`）。
- 认证：`JWT_ACCESS_TTL=2h`、`JWT_REFRESH_TTL=365d`；APP 默认地址 `https://www.chlszkj.com`。
- 独立手工 DDL：`V2.2__*`、`V2.3__*`、`V2.4__*`、`V2.5__call_recording.sql`、`V2.6__unlimited_customer_remark.sql`、`V2.7__unlimited_import_phone.sql`（不进冻结迁移链，冻结链台账 `km_schema_migration` DONE=12）。
- 文档台账：`docs/更新记录.md` V1.21；`tests/docs_baseline.sha256` A8.2 PASS（28 文件）。
