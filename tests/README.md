# M1 第一批（T-01 基建 + T-02 DDL）独立静态契约验证

> 验证人：QA 工程师 严过关。本目录是**静态契约验证**产出，**不代表**三端 build
> 通过、迁移已在 MySQL 执行、或 M1 已通过。工程师自检 `IS_PASS: YES` 不被采信，
> 工作区既有的 QA 报告结论同样不被采信（v2 是第 2 轮独立复核后的重写版，
> v2.1 是第 3 轮「验证器自身缺陷」修正：C10.7 占位逻辑改为真实校验）。

## 一、文件说明

| 文件 | 作用 |
|---|---|
| `verify_m1.py` | 主验证器 v2.1。14 类契约、**101 个检查项全部可执行（0 SKIP）** + 28 个 unittest 真实断言；自动生成报告 |
| `test_algorithm_vectors.py` | 固定测试向量独立校验（Python 标准库；正则从 TS 读向量、不硬编码期望值）。被 `C10.7` 用 `subprocess` 实跑 |
| `test_m1_contracts.py` | unittest 兼容入口（`M1ContractTests` 定义在 `verify_m1.py` 内） |
| `M1_verification_report.md` | **真实运行结果**，由 `verify_m1.py` 自动生成，可重复覆盖 |
| `README.md` | 本文件：运行方式与覆盖矩阵 |

## 二、运行方式

环境：Python 3.13 标准库；Node 22（可选，用于跨语言实跑 TS 纯函数）；
`bash -n`。**不安装任何第三方包**，不执行 `pnpm install` / `tsc` / Gradle /
docker / mysql。

```bash
# 在工作区根目录 F:\works\CRM\ 执行（Windows Git Bash / PowerShell 均可）
python tests/verify_m1.py                 # 全部检查 + unittest 套件 + 外部 unittest -v 实跑 + 落盘报告
python tests/verify_m1.py --no-report    # 只打印到 stdout，不写报告
python -m unittest tests.test_m1_contracts -v   # 仅真实 unittest 断言
python tests/test_m1_contracts.py -v            # 同上
python tests/test_algorithm_vectors.py          # 独立固定向量校验（4/4 vectors matched）
```

退出码：`0` = 无 FAIL；`1` = 存在 FAIL。
报告路径：`tests/M1_verification_report.md`（每次运行重新生成）。

### 环境降级行为

- **Node 22 不可用** → `C10.4` / `C10.5` 标记 SKIP（如实说明），
  `C10.6` 的 Python 纯标准库独立复算仍执行；
- **`bash` 不可用** → `C13.1` / `C13.2` 记为 FAIL（不吞异常）；
- **`C10.7` 不降级**：脚本缺失、无法启动、退出码非 0、stdout 不含
  `4/4 vectors matched`、TS 向量结构不全、独立复算不一致，任一命中即 FAIL；
- 其余检查不依赖任何外部环境。
- docker / mysql / sqlite3 / PyYAML 在本轮**不可用**，对应验证项列入
  报告「未验证项清单」，不混入通过率。

## 三、覆盖矩阵（14 类契约 ↔ 检查项）

| 类别 | 契约来源 | 检查项 | 关键方法 |
|---|---|---|---|
| C1 文件完整性 | 派工单 §三.1 | C1.1~C1.6 | 84 文件非空；`index.ts` re-export 目标存在；`MIGRATION_FILES` ↔ 磁盘集合相等 |
| C2 迁移顺序 | §三.2 | C2.1~C2.10 | order 连续唯一、依赖 DAG 无环、版本序 `V2.1 < V2.1.1 < V2.1.2`、`forward=false` 不在正向序列、`docs/ddl` 分段顺序一致 |
| C3 JSON/配置/编排 | §三.3 | C3.1~C3.8 | `json.loads` 全通过；无 tab；缩进 2 倍数；无重复顶层键；**展开 YAML 锚点后**全服务 `TZ=Asia/Shanghai`；DB/Redis/MinIO 无 `ports:`；仅 nginx 发布 443；`.env.example` 时区 |
| C4 SQL 静态结构 | §三.4 | C4.1~C4.10 + C4.5b | 29 张表全有 PK；零 `FOREIGN KEY`；`completion_rate DECIMAL(20,10)`；零 `DECIMAL(6,4)`；非生成列 `ADD COLUMN ... DEFAULT`；`customer_system_tag` / `tpl_favorite` / `performance_result` / `call_token_ledger` / `call_session` 列契约 |
| C5 V1.0 兼容 | §三.5 | C5.1~C5.6 | `verification_record`/`task` 零 ALTER；四变量逐字；快照 + `SHA2` 强校验 + `EXIT HANDLER ... ROLLBACK`；回滚脚本 `forward=false` |
| C6 R-A / R-C 绩效 | 排期 §2 R-A/R-C、MVP §7.1 | C6.1~C6.7 | USER 作用域、双目标可写、三列快照；`Decimal` + `ROUND_HALF_UP` 独立重算 `500/660→7575.76`、`400/440→9090.91`；断言展示值 `0.7576→7576.00` 为错误值 |
| C7 R-B 回流即时化 | 排期 §2 R-B、MVP §7.3 | C7.1~C7.5 | 三个废止键只在 `DEPRECATED_CONFIG_KEYS` 与 `DELETE` 清理语句；无 `pool.over_limit`；`manual_ticket` 零 INSERT；`pool_cooldown` + 24h |
| C8 R-D / R-F 模板 | 排期 §2 R-D/R-F | C8.1~C8.6 | `transfer_status` 四值；`tpl_attachment` 四列；`tpl_change_log` action 扩三项；**模板事件恰 2 个**；零学习埋点；`uk_type` 零出现 |
| C9 事件与错误码 | §三.9 | C9.1~C9.8 | 26 事件逐一核对（5+19+2）；错误码 31 个必需码 + CH-13 17 码；`ERROR_MESSAGES` 全覆盖；`CFG_*` 与 4xxxx 码 TS↔SQL 无拼写漂移 |
| C10 算法一致性 | §三.10、技术文档 §10.7 | C10.1~C10.7（**7 PASS / 0 FAIL / 0 SKIP**） | canonical 10 字段顺序；JSON Schema 一致；dedup `SHA256(salesId\|phoneHash\|callDateMs\|durationSec)`；**Python 独立复算样例** + Node 22 实跑 TS 交叉验证；**C10.7 已由占位 SKIP/FAIL 升级为真实校验**：`subprocess` 实跑 `test_algorithm_vectors.py`（exit 0 + stdout `4/4 vectors matched`）+ 独立解析 TS 断言 `DEDUP_TEST_VECTORS` / `CANONICAL_TEST_VECTORS` 各 ≥2 组且每组必备字段、固定 nonce/salt 存在 + QA 自身 `hashlib.sha256` 与 HKDF+HMAC 逐组复算比对 |
| C11 导出白名单 | §三.11、技术文档 §10.6 | C11.1~C11.3 | 禁用字段/手机号明文明确列出；`assertExportFieldsSafe` 映射 `42203` |
| C12 禁用项扫描 | §三.12 | C12.1~C12.15 | `setInterval`/`Timer`/`postDelayed`/`.dart`/`pubspec.yaml`/`MethodChannel`/`FlutterPlugin`/`ios/`/`Swift`/`DECIMAL(6,4)`/`FOREIGN KEY`/`pool.over_limit`/`tpl_view_log`/`uk_type`/中文学习埋点，**含注释行**，命中即失败 |
| C13 脚本与配置 | §三.13 | C13.1~C13.5 | `bash -n` 两个脚本；`preflight: false`；`AndroidManifest` 6 权限 + `usesCleartextTraffic=false`；Gradle `minSdk 26 / targetSdk 34 / versionName "2.1.0"` |
| C14 存量模板迁移无损 | §三.14、技术文档 §15.2 | C14.1~C14.4 | `INSERT ... SELECT` 保留原值；`UPDATE ... SET` 段未改写 `content`/`updated_by`/`updated_at`；四项强校验；快照表四列 |

### 判定口径

| 状态 | 含义 |
|---|---|
| PASS | 契约满足（真实断言，非占位） |
| FAIL | 契约不满足，记录 `文件:行号 + 期望 vs 实际` |
| SKIP | 环境/资料限制导致本轮无法判定，**记录原因，绝不冒充通过** |

### 智能路由

- 任一 FAIL → `ROUTE: Engineer`（源码 Bug，报告列失败项与行号）
- 检查项本身有 Bug → `ROUTE: QA`（QA 自行修复脚本并重跑，**不代改源码**）
- 全部通过 → `ROUTE: NoOne`
- **源码缺陷**测试循环严格遵守 **最多 2 轮**：第 1 轮发现 3 个 FAIL 均为验证器
  自身 Bug（ROUTE: QA），第 2 轮修复后回归（详见报告第 2 节）；
- 第 3 轮是主理人指派的 **QA 验证器自身缺陷修正**（C10.7 占位 tripwire 在向量
  补齐后把 SKIP 误判为 FAIL），不产生源码 Bug 路由、不新增源码测试轮次：
  `ROUTE: QA → NoOne`，最终 **101 PASS / 0 FAIL / 0 SKIP / 100.0%**。

## 四、v2 相对 v1 的修正（重要）

既有 `verify_m1.py` v1 报告了 3 个 FAIL，经独立复核**全部是验证脚本自身 Bug**：

| 原 FAIL | 根因 | 证据 |
|---|---|---|
| C3.5 缺 TZ | 未展开 `<<: *mysql-common` YAML 锚点继承 | `docker-compose.yml:9-18`（锚点内 `<<: *tz` + `TZ: Asia/Shanghai`）、`:52-53`/`:71-72`/`:90-91` |
| C8.4 模板事件 | 全文宽松正则把 `template.dto.ts` 等**文件名**当事件名 | `event-catalog.ts:83-86` 恰 2 个模板事件；全仓引号字符串字面量中 `template.*` 恰 2 个 |
| C14.2 未找到 UPDATE | 迁移脚本是**存储过程**，`UPDATE ... SET` 以分号结束、无 `WHERE COALESCE` 尾巴 | `V2.1.1__migrate_v1_templates.sql:17-19`、`:62-79` |

另修正 unittest `test_25` 的解包 Bug（`BANNED_SCANS` 为 3 元组，v1 按 2 元组
解包导致 1 个 error）；修复后 28 项断言全绿。该 error 同样是 QA 脚本自身缺陷。

v2 另**收紧**两处放宽：禁用项扫描不再排除注释行；删除 `C13.6` 人为 SKIP
（按派工单「Gradle 配置含三项」的合并口径判定）。

### 4.1 v2.1（第 3 轮）：C10.7 由占位 tripwire 改为真实校验

| 项 | 内容 |
|---|---|
| 缺陷 | 旧 C10.7 无向量时 `skip(...)`，一旦检测到向量标记就 `require(False, ...)` 硬判 FAIL。工程师补齐向量后，全量结果由「100 PASS / 1 SKIP / 0 FAIL」误变为「100 PASS / 0 SKIP / 1 FAIL」 |
| 定性 | 断言本身是占位、源码无缺陷 → **ROUTE: QA**，QA 自行修脚本，不代改源码 |
| 修复 | ① `subprocess` 实跑 `python tests/test_algorithm_vectors.py`，断言 exit 0 + stdout 含 `4/4 vectors matched`；② 独立解析 TS 断言两个向量数组各 ≥2 组、每组含 `expectedDedupKey` / `expectedCanonical` / `expectedChecksum`、固定 nonce/salt 常量存在；③ QA 自身 `hashlib.sha256` 逐组复算 dedup 并比对；④ QA 自身 HKDF+HMAC 逐组复算 canonical/checksum 并比对 |
| 自证 | 6 个负向变异（篡改 hex、删字段、删 nonce、伪造 stdout、伪造 exit code 等）全部被拦截，原始向量 PASS |
| 不放宽 | 其余 100 项检查逻辑一字未改；禁用项扫描**仍含注释行**；`transfer_status` 裁决记为**已关闭** |
| 结果 | `101 PASS / 0 FAIL / 0 SKIP`，执行项与全项通过率均 `100.0%`，`FINAL ROUTE: NoOne` |

## 五、未验证项（不得据此宣告 M1 通过）

三端真实 build / `pnpm install` / TS 类型检查 / ESLint / Vitest / Gradle /
MySQL 迁移执行 / staging DDL / 回滚演练 / `docker compose config` / CI 绿 /
100 并发与看板延迟等运行时门槛 / M1 退出条件中依赖真实环境的部分。
完整清单见 `M1_verification_report.md` 第 8 节。

> 源码契约静态验证通过 ≠ M1 门禁通过。**不得据此放行 T-04**；
> 是否放行 T-03 及前置条件见报告第 10 节。
