# 客脉 KeiMai CRM · APP 端实现说明（V2.2）

| 项 | 内容 |
|---|---|
| 文档编号 | **KM-TDD-APP-2026-001** |
| 版本 | **V2.2** |
| 日期 | **2026-12-09** |
| 状态 | 现行 · APP 端首版实现记录（以代码为准） |
| 定位 | 记录 `mobile/` Android 端**已实现**的范围、后端契约变更、采集与上报链路、验证结果与未验证项 |
| 变更号 | CH-21 ~ CH-24 |
| 冲突裁决 | 文档与代码冲突时**以代码为准**（见 §9 冲突登记） |

---

## 1. 范围与结论

### 1.1 一句话结论

销售人员可在 APP 内登录 → 查看本人客户/公共池 → 抢领 → 在客户详情页**唤起系统拨号** → APP 自动采集该通电话的**通话时长**并上报服务端入账；断网时进离线队列，联网后自动补传。

### 1.2 技术栈（代码事实）

| 维度 | 现状 |
|---|---|
| 语言 / UI | **纯 Kotlin + Jetpack Compose（Material 3）** |
| 依赖注入 | Hilt（含 `@HiltWorker`） |
| 网络 | Retrofit + kotlinx.serialization + OkHttp（`BaseUrlInterceptor` 动态改主机） |
| 本地存储 | Room（v1，`exportSchema=false`）+ `EncryptedSharedPreferences`（Android Keystore） |
| 后台任务 | WorkManager（唯一任务 `km-call-report-upload`，指数退避 30s，最多 8 次） |
| 构建 | Gradle 8.9 wrapper / AGP 8.5.2 / Kotlin 2.0.20 / KSP / compileSdk 34 / minSdk 26 / targetSdk 34 |
| 版本 | `versionName = 2.1.0`（与 `APP_CONTRACT.MIN_APP_VERSION` 对齐） |

> ⚠ 与 `docs/通话时长采集与绩效模块技术方案.md`（Flutter + `MethodChannel('km/call')`）**冲突**，
> 以 `mobile/app/build.gradle.kts` 的 "Pure Kotlin Android project" 与实际源码为准，详见 §9。

### 1.3 已实现 / 未实现

| 功能 | 状态 |
|---|---|
| 登录（账号密码 + 可改服务器地址） | ✅ |
| 我的客户列表 / 公共池列表 / 抢领（乐观锁 version） | ✅ |
| 客户详情（工商字段 + 轨迹 + 呼叫按钮） | ✅ |
| 拨号取号（服务端一次性下发明文号码） | ✅ |
| 通话时长采集（CallLog + 自计时双源） | ✅ |
| 上报（含签名 checksum、dedupKey 幂等） | ✅ |
| 离线补传队列（Room + WorkManager） | ✅ |
| 进程被杀后的在途会话回补 | ✅ |
| 通话记录列表 | ✅ |
| 我的 / 本月绩效 / 当前阈值 / 待补传条数 | ✅ |
| WebSocket 实时推送 | ❌ 首版不做（遵守零轮询，改手势刷新 + 通话后刷新） |
| 微信好友验证 / 公告 | ❌ 后端无对应模块，无法实现 |
| 通话录音 | ❌ 未做（涉合规，待拍板，见 §8） |

---

## 2. 后端契约变更（CH-21 / CH-22）

### 2.1 CH-21 拨号取号：明文号码 + 权威盲索引

**问题**：端侧要拨号就必须拿到明文号码，但客户列表/详情对 SALES 恒脱敏；原契约要求端侧自算
`phoneHash` 并回传，服务端只与「客户端自己上传的值」比对（见 `issues/003`），可伪造。

**变更**：

| 位置 | 变更 |
|---|---|
| `packages/shared/src/dto/call-report.dto.ts` | `CallTokenResponse` 增加 `phone`（明文）与 `phoneHash`（权威）；请求侧 `phoneHash` 改 `optional()` |
| `apps/api/src/modules/call/call.dto.ts` | `CallTokenQuery.phoneHash` 可选 |
| `apps/api/src/modules/call/call-token.service.ts` | 用 `customer.phone_hash`（HMAC 盲索引）作权威值；用 `AesGcmService` 解密 `phone_enc` 下发明文；端侧传入的 `phoneHash` **一律忽略**；签发写 `sys_operation_log`（`action=CALL_TOKEN_ISSUE_PLAIN_PHONE`、`bizType=CALL`、`target=customer`）；解密失败抛 `50001` |
| `apps/api/src/modules/call/call.module.ts` | `forFeature` 增加 `OperationLogEntity` |

**新契约**：

```
POST /api/v1/calls/token
请求 { customerId, phoneHash?, appVersion, deviceId, clientRequestId }
响应 { callToken, phone, phoneHash, thresholdSnapshotSec, thresholdLevel,
        issuedAt, activeExpiresAt, snapshotRetainUntil, salesNameSnapshot }
```

- `phone`：**仅内存使用，禁止落盘**（端侧只把后四位写进 Room 用于匹配 CallLog）。
- `phoneHash`：上报必须**原样回带**，不一致服务端判 `40913`。
- 明文下发必留痕：每次签发写一条操作日志（与 `CUSTOMER_READ_PLAIN_PHONE` 同口径）。

### 2.2 CH-22 上报宽限期

**问题**：令牌 `activeExpiresAt = issued_at + 300s` 原被用来卡上报，超过 5 分钟的长通话会被判
`40913` 丢数据。

**变更**：`packages/shared` 新增 `CALL_REPORT_GRACE_SEC = 4 * 60 * 60`；
`call-report.service.ts` 判定改为 `activeExpiresAt + grace < now` 才拒。
即 **TTL 只约束拨打窗口，上报在 4 小时宽限期内有效**。

### 2.3 上报校验顺序（未变，代码事实）

`dedupKey` 幂等 → 令牌（存在 / `ISSUED` / 本人或 ADMIN / 宽限期 / `phoneHash` 一致）
→ `snapshotMatches`（阈值秒数 + 级别 + `thresholdIssuedAt` 逐字比对，否则 `40914`）
→ `belongMonthOf(callDateMs)` 必须等于 `belongMonth`（否则 `42201`）→ `judgeCall` 一次性判定 → 落 `call_session`。

> ⚠ `thresholdIssuedAt` 逐字比对是脆弱契约，见 `issues/006`；端侧当前**原样字符串回带**，不受影响。

---

## 3. APP 端模块结构

```
mobile/app/src/main/kotlin/com/keimai/crm/
├── KeiMaiApplication.kt          # @HiltAndroidApp + WorkManager Configuration.Provider
├── MainActivity.kt               # @AndroidEntryPoint，onResume 兜底触发采集
├── core/
│   ├── config/AppConfig.kt       # 版本、时区、API 前缀
│   ├── crypto/ReportSigner.kt    # canonical / HKDF / HMAC / dedupKey / 号码归一化
│   ├── net/                      # ApiEnvelope、ApiService、TokenStore、拦截器、SessionRefresher、ErrorCodes
│   └── time/TimeUtil.kt          # 归属月（+08:00）、ISO、时长格式化
├── data/
│   ├── local/                    # Room：pending_report（待补传）、open_call_session（在途会话）
│   ├── queue/                    # ReportQueue + ReportUploadWorker
│   └── repo/                     # Auth / Customer / Call / Performance
├── feature/
│   ├── auth/LoginScreen.kt
│   ├── customers/                # 列表 + 公共池抢领 + 详情（含呼叫按钮与轨迹）
│   ├── call/                     # CallCoordinator、CallLogReader、CallStateWatcher、
│   │                             # CallForegroundService、CallReportFactory、CallPermissions、CallRecordsScreen
│   └── me/MeScreen.kt            # 账号 / 绩效 / 阈值 / 服务器地址 / 登出
└── ui/                           # AppViewModel、KeiMaiRoot（三页签 + 通话状态条）、theme、common（Dict/Widgets）
```

---

## 4. 拨号与通话时长采集链路（CH-23）

```
点击「呼叫客户」
  → CallCoordinator.dial(customerId, name)
      1. POST /calls/token 取明文号码 + 权威 phoneHash + 阈值快照
      2. 写 Room open_call_session（令牌/快照/号码后四位；不落明文）
      3. 起前台服务（specialUse）+ PhoneStateListener + CallLog ContentObserver
      4. ACTION_CALL（无 CALL_PHONE 时降级 ACTION_DIAL 预填）
  → 通话结束（IDLE / CallLog 变化 / 回到前台，幂等触发 resolve()）
      5. 读 CallLog（指数退避 0/400/1000/2500/5000ms 覆盖系统落库延迟）
      6. 交叉校验：CallLog 时长 vs OFFHOOK→IDLE 自计时
      7. 组装 24 字段报文（含 canonical 签名 checksum、dedupKey）
      8. 入 Room pending_report → WorkManager 有网补传
```

### 4.1 采集口径

| 项 | 规则 |
|---|---|
| 主源（方案 A） | 系统 `CallLog.Calls.DURATION`（`QUERY_ARG_SORT_COLUMNS/DIRECTION/LIMIT` 查询 + ContentObserver + AppOps `OPSTR_READ_CALL_LOG` 二次校验 + 5s 时钟容忍） |
| 校验源（方案 B） | `PhoneStateListener` OFFHOOK→IDLE 自计时 |
| 取值 | 两者都在 → 以 A 为准；差值 ≤ 3s 记 `HIGH`，否则 `MEDIUM`；只有其一 → `MEDIUM` |
| 方向 | CallLog `INCOMING_TYPE` → `INCOMING`；`MISSED_TYPE` → `MISSED`；其余 `OUTGOING` |
| 未采集到 | 本次不计入（`Failed` 状态），删除在途会话 |
| 归属月 | `callDateMs + 8h` 取 UTC 年月（等价 `Asia/Shanghai` 固定 +08:00），与服务端 `belongMonthOf` 同口径 |

### 4.2 进程被杀回补

冷启动 `AppViewModel.init → CallCoordinator.recoverOpenSessions()`：
遍历 Room `open_call_session`，再读一次 CallLog 补上报；超过 30 分钟仍无记录则丢弃，避免无限堆积。

### 4.3 上报与重试

- 幂等键 `dedupKey` 作 Room 主键，重复入队不产生重复数据。
- `ReportUploadWorker`：成功即出队；**永久性错误码**（`40913`/`40914`/`42201`/`42207`/`40301`/`40302`/`40401`）直接出队不重试；网络类错误保留并按指数退避重试，8 次后 `failure` 但数据仍在 Room。
- 服务端当前**不校验 checksum**（`issues/003`），端侧仍按 shared 向量计算，为后续开启校验预留。

---

## 5. 权限与降级矩阵

| 权限 | 用途 | 缺失时 |
|---|---|---|
| `CALL_PHONE` | 直接拨号 | 降级 `ACTION_DIAL`（拨号盘预填），仍可通话，号码匹配退化为纯时间窗口 |
| `READ_CALL_LOG` | 方案 A 读系统时长 | 仅用方案 B 自计时，置信度 `MEDIUM` |
| `READ_PHONE_STATE` | 方案 B 自计时 | 仅用方案 A，置信度 `MEDIUM` |
| `POST_NOTIFICATIONS`（13+） | 前台服务通知 | 前台服务仍运行，仅无通知 |
| `INTERNET` / `ACCESS_NETWORK_STATE` | 上报与在线判定 | 离线入队 |

前台服务类型用 `specialUse`（`phoneCall` 要求 APP 自身是通话宿主，本场景不满足）。

---

## 6. 本地构建与验证（实测）

| 项 | 命令 | 结果 |
|---|---|---|
| 编译 | `gradlew -p F:\works\CRM\mobile :app:assembleDebug` | **BUILD SUCCESSFUL**（JDK `C:\Users\Administrator\.jdks\jbr-21.0.11`） |
| 产物 | `mobile/app/build/outputs/apk/debug/app-debug.apk` | 12,349,151 B |
| 端侧单测 | `gradlew -p F:\works\CRM\mobile :app:testDebugUnitTest` | `ReportSignerTest` **8 项全通过**（canonical 串、checksum、dedupKey、号码归一化、sha256 同源，与 shared 向量对齐） |
| 后端冒烟 | `pwsh -File F:\works\CRM\tests\local_smoke.ps1` | **34 / 34 PASS**（含令牌下发明文号码与权威 phoneHash、上报、幂等、篡改拒绝） |
| 后端单测 | `pnpm --filter @keimai/api test` | 155 / 155 通过 |

**安装到设备**（需自行准备 adb 或直接拷贝 APK）：

```powershell
adb install -r F:\works\CRM\mobile\app\build\outputs\apk\debug\app-debug.apk
```

- 模拟器：默认地址 `http://10.0.2.2:8443`（debug 构建已放行明文流量 + user CA）。
- 真机：登录页「修改服务器地址」或「我的 → 服务器地址」填 `http://<局域网 IP>:8443`。

---

## 7. 未验证项（诚实边界）

| # | 未验证 | 原因 / 复现方式 |
|---|---|---|
| U-1 | **真机/模拟器运行时行为**（拨号、CallLog 采集、权限弹窗、UI 渲染） | 本机无 Android 设备/模拟器，仅完成编译与单测；需 `adb install` 后人工验证 |
| U-2 | `EncryptedSharedPreferences` 在目标设备的 Keystore 行为 | 失败时端侧**不回退明文**，改为仅内存会话（每次冷启动需重新登录），属设计选择，需真机确认 |
| U-3 | WorkManager 补传在厂商省电策略下的表现 | 需真机长时间观察 |
| U-4 | release 构建（`assembleRelease`） | 需签名材料（`KM_KEYSTORE_PATH` 等），未验证 |
| U-5 | 40914 偶发（`issues/006`） | 端侧原样回带 `issuedAt`，理论不受影响；需真机长跑确认 |

---

## 8. 待确认口径（P0，阻塞产品定稿）

| # | 问题 | 影响 |
|---|---|---|
| Q-1 | 30 秒有效通话口径是否排除语音信箱 / IVR？ | 影响 `judgeCall` 与 `QUEUE_TYPE.EXCLUDED` 的端侧上报取值 |
| Q-2 | 呼入是否计入绩效？ | 端侧已按 CallLog 方向如实上报 `INCOMING`/`MISSED`，是否计绩效由服务端判定规则决定 |
| Q-3 | 是否需要通话录音？ | 涉合规（告知与存储），当前未实现 |
| Q-4 | 是否接受企业内部分发（不上应用市场）？ | 影响是否需要 `QUERY_ALL_PACKAGES`、后台弹窗等额外合规改造 |

---

## 9. 文档与代码冲突登记

| # | 文档位置 | 原表述 | 代码现状 | 处置 |
|---|---|---|---|---|
| C-1 | `docs/通话时长采集与绩效模块技术方案.md` | Flutter + `MethodChannel('km/call')` 插件方案 | `mobile/app/build.gradle.kts` 注释 "Pure Kotlin Android project"，实际为纯 Kotlin + Compose | **以代码为准**；该文档的采集方案章节应视为历史方案，采集口径以本文 §4 为准 |
| C-2 | 同上 | 端侧自算 `phoneHash` 并回传 | 服务端改为下发权威 `customer.phone_hash`，端侧值被忽略（CH-21） | **以代码为准** |
| C-3 | 同上 | 令牌 TTL 300s 同时约束上报 | 上报宽限期 4h（CH-22） | **以代码为准** |
| C-4 | `docs/APP部署准备清单.md` | APP 端能力清单 | 首版实现范围见本文 §1.3 | 以本文为准 |

---

## 10. 修订记录

| 版本 | 日期 | 修订人 | 说明 |
|---|---|---|---|
| V2.2 | 2026-12-09 | 伍柏川（主理人）· AI 助手按代码实测整理 | 首版：记录 APP 端实现范围、后端契约变更 CH-21/CH-22、采集与上报链路、验证结果、未验证项与待确认口径 |
