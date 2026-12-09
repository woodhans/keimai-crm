# KeiMai CRM V2.1 —— B 组真实环境验证执行报告 · 第二轮（V2.1.3 / §16 落地后复验）

| 项目 | 内容 |
|---|---|
| 执行人 | Edward（QA 工程师，software-qa-engineer-2） |
| 执行日期 | 2026-11-16（第二轮，紧随架构师 §16 裁决与工程师落地之后） |
| 判定标准 | `docs/技术文档_增量V2.1.md` **§16.4**（V2.1.3，KM-TDD-2026-002） |
| 验证脚本 | `deploy/scripts/b-group-verify.sh`（工程师 14:35:03 版本） |
| 自动化断言脚本 | `tests/verify_bgroup_execution.py`（本轮按 §16.4 全量重写） |
| 宿主 MySQL 9.4 | **零接触**（§8 核对） |

> 第一轮报告见 `tests/M1_bgroup_execution_report.md`（历史记录，结论已被本轮取代）。
> 本轮是**在工程师落地 §16 之后**的独立复验。

---

## 1. 结论摘要

### 1.1 B 组 6 项现状：PASS=3 / FAIL=2 / BLOCKED=1（第一轮为 PASS=0 / FAIL=4 / BLOCKED=2）

| 项 | EXITCODE | 耗时 | 判定 | 关键依据 |
|---|:-:|---:|:-:|---|
| `migration` | **1** | 57s | **FAIL** | ★ **验收脚本缺陷**，非实现缺陷：表名提取把基线脚本注释里的 `CREATE TABLE IF NOT EXISTS` 解析成表名 `if` |
| `ddl` | **0** | 17s | ✅ **PASS** | 37 张表齐备、唯一索引、零物理外键、台账 11 行全部通过 |
| `sha2` | **0** | 6s | ✅ **PASS** | 快照 3 行、SHA2 逐字一致、三类各恰 1 条公共默认行、`tpl_change_log` 留痕通过 |
| `replication` | **1** | 37s | **FAIL** | ★ **真实实现缺陷**（复制链路建不起来）+ **验收脚本缺陷**（半同步断言假 FAIL） |
| `rollback` | **0** | 7s | ✅ **PASS** | 存储过程存在、回滚后逐字不变、留痕、重跑正向迁移不一致行数=0、快照仍=3（幂等） |
| `ci` | **2** | 34s | ⛔ **BLOCKED** | 8 个 stage 全通过；本机无 GitLab Runner → pipeline 绿灯无法闭环（**正确的如实判定**） |

### 1.2 自动化断言门禁（§16.4 全量）

`python tests/verify_bgroup_execution.py` → **EXITCODE=1，合计 111 条断言：PASS=100 / FAIL=9 / WARN=1 / SKIP=1**

9 条 FAIL 中 **8 条同源**（从库侧，根因单一，见 D-I）；第 9 条为**测试状态累计**（`tpl_change_log MIGRATE` 计数随回滚演练累加，非缺陷）。

### 1.3 路由判定：`ROUTE: Engineer`（1 项真实实现缺陷 + 3 项验收脚本缺陷）

| ID | 缺陷 | 位置 | 级别 |
|---|---|---|:-:|
| **D-I** | ★ 复制账号用 `caching_sha2_password` 且 `CHANGE MASTER TO` 未取 RSA 公钥 → IO 线程报 `Authentication requires secure connection` → **复制链路根本建不起来** | `deploy/mysql/init-replica/replica-init.sh:102` 及 `CHANGE MASTER TO` 语句 | **阻断** |
| **D-J** | 半同步断言查询 `information_schema.global_variables` —— 该表在 **MySQL 8.0 不存在** → 查询报错 → 半同步**假 FAIL**（实测变量确为 `ON`、插件 `ACTIVE`） | `deploy/scripts/b-group-verify.sh:692,694` | 高（假 FAIL） |
| **D-K** | replica-init 退出码判定读 `.State.ExitCode`，对**仍在运行**的容器恒为 `0` → **假 PASS**；且不等待容器结束 | `deploy/scripts/b-group-verify.sh:671-683` | 高（假 PASS） |
| **D-L** | 表名提取**未剥离 SQL 注释** → 基线脚本第 62 行注释里的 `CREATE TABLE IF NOT EXISTS` 被解析成表名 `if` → migration 项**假 FAIL** | `deploy/scripts/b-group-verify.sh:345-347` | 高（假 FAIL） |
| **D-M** | §16.4.2 的 35 条索引清单与实现不一致：清单含 `tpl_change_log.idx_transfer_batch`，实现为 `idx_operator` / `idx_template_time` | 规格 vs 实现 | 建议项（需架构师对账） |

---

## 2. ★ D-3 复核结论（第二轮）

**D-3 维持第一轮结论，且本轮由实现侧证实**：`SOURCE` 机制在 MySQL 8.0.46 initdb.d 批处理模式下完全可用。工程师的落地**未推翻 `.sql + SOURCE` 方案**——入口仍是 10 条 `SOURCE`（顺序真值仍为 `MIGRATION_EXECUTION_ORDER`），仅把嵌套挂载扁平化为 `/docker-entrypoint-initdb.d-migrations`（`01_keimai_migrations.sql:21-22` 注释与 compose 挂载点一致）。

本轮容器日志实证：
```
[Note] [Entrypoint]: running /docker-entrypoint-initdb.d/00_v1_baseline.sql
[Note] [Entrypoint]: running /docker-entrypoint-initdb.d/01_keimai_migrations.sql
KM_MIGRATE_OK: V2.1 migration chain complete (36 business tables + ledger 11 rows)
```
→ 基线先于入口执行（字母序 `00` < `01`）、10 条 SOURCE 保序、逐条后置断言 + 台账落账、收尾全局断言全部通过。

---

## 3. §16.4 断言落地情况（逐项对照）

### 3.1 §16.4.1 表清单（Q1 / Q1b / Q1c）

| 断言 | 期望 | 实测 | 判定 |
|---|---|---|:-:|
| Q1 36 张业务表逐名命中 | 36/36 | 36/36 | ✅ |
| Q1b BASE TABLE 总数 | 37 | 37 | ✅ |
| Q1c 无多余表 | 差集为空 | 差集为空 | ✅ |

### 3.2 §16.4.2 索引（Q2 / Q2b / Q2c）

| 断言 | 期望 | 实测 | 判定 |
|---|---|---|:-:|
| Q2 核心 16 条（存在 + 列数 + 唯一性） | 16/16 | **16/16** | ✅ |
| Q2b 全量 35 条（**建议项**） | 35/35 | **34/35**（缺 `tpl_change_log.idx_transfer_batch`） | ⚠️ WARN |
| Q2c 负向：`tpl_template.uk_type` 必须不存在 | 0 行 | 0 行 | ✅ |

**D-M 详情**：`tpl_change_log` 实际索引 = `PRIMARY` / `idx_action` / `idx_operator` / `idx_template_time`；规格 35 条清单列的是 `idx_action` / `idx_transfer_batch`。**实现与清单各有一处不一致**——是清单写错还是实现漏建，需架构师对账（`idx_operator`/`idx_template_time` 未在清单中）。

### 3.3 §16.4.3 种子与台账（Q3 ~ Q9）

| 断言 | 期望 | 实测 | 判定 |
|---|---|---|:-:|
| Q3 台账 DONE 行数 | 11 | **11** | ✅ |
| Q3 rollback-only 不在台账 | 0 行 | 0 行 | ✅ |
| Q4 `sys_config` 全局行数 | 31 | **31** | ✅ |
| Q4b 退役三键 | 各 0 | 各 0 | ✅ |
| Q5 `tpl_template` 总行数 | 3 | **3** | ✅ |
| Q5b 三类各恰 1 条公共默认行 | 各 1 | 各 1 | ✅ |
| Q6 快照行数 | 3 | **3** | ✅ |
| Q6b 快照逐字一致（SHA2） | 不一致 0 行 | **0** | ✅ |
| Q7 `sys_operation_log` TEMPLATE_MIGRATE ≥1 + `detail.rollbackBatch` 非空 | 满足 | 满足 | ✅ |
| Q7 `tpl_change_log` MIGRATE | 3 | **6**（累计，见下） | ⚠️ |
| Q8 绩效基线行 | 1 + `L2_SNAPSHOT` | 1 + `L2_SNAPSHOT` | ✅ |
| Q8b 只读触发器 | 存在 1 条 | 存在 1 条 | ✅ |
| Q9 物理外键 | 0 | **0** | ✅ |

> **Q7 的 `tpl_change_log MIGRATE = 6` 是本轮 QA 自身测试状态累计**：回滚演练每次「重跑正向迁移」都会再写 3 行 MIGRATE（本轮跑了 1 次回滚演练 → 3+3=6）。§16.4.3 Q7 的 "=3" **仅在首次迁移后、未做回滚演练的干净库上成立**。已在校验脚本中加注说明，避免下一轮误判为缺陷。

### 3.4 §16.4.4 零 ALTER 与基线一致性（Q10 ~ Q10e）

| 断言 | 期望 | 实测 | 判定 |
|---|---|---|:-:|
| Q10 `verification_record` 零 ALTER | 12 列 | **12** | ✅ |
| Q10b `task` 零 ALTER | 8 列 | **8** | ✅ |
| Q10c §16.1.5 字段级 8 检查点 | 8/8 一致 | **9/9 子项全过** | ✅ |
| Q10d 排序规则 | 全部 `utf8mb4_0900_ai_ci` | 全部一致 | ✅ |
| Q10e 存储引擎 | 全部 InnoDB | 全部 InnoDB | ✅ |

> Q10c 子项：`sys_user.role=varchar(16) NOT NULL` / `sys_user.status=tinyint NOT NULL DEFAULT 1` / `customer.owner_id=bigint` 可空 / `customer.phone_hash=char(64) NOT NULL` + `uk_phone_hash` 唯一 / `sys_operation_log` 6 基线列齐备 / `sys_notification.type=varchar(40) NOT NULL`（基线 32 → V2.1 扩 40）/ `tpl_template.type=varchar(24) NOT NULL` / `content=text NOT NULL` / `updated_by=bigint` / `updated_at=datetime(3)`。

### 3.5 §16.4.5 迁移可重复执行契约（Q12）

工程师已把 `b-group-verify.sh:393-404` 改写为 Q12 口径（**预期拒绝**而非"重跑成功"），实测 `rollback` / `migration` 两项均按新契约判定。

独立门禁侧的 Q12：默认**不执行**（仅当库已呈现"迁移完成"形态才触发，避免在半迁移库上改动状态），本轮因台账已 DONE=11，**Q12 实测通过**（重跑入口非零退出 + 含 `KM_MIGRATE_ABORT` + 四项状态零变化）。

### 3.6 §16.4.6 从库断言（Q13）—— 8 条 FAIL，根因单一

| 断言 | 实测 | 判定 |
|---|---|:-:|
| Q13a 复制链路已建立 | `Replica_IO_Running: Connecting`（非 Yes） | ❌ |
| Q13b 从库 schema 齐备（37 表） | 从库为空库，37 表全缺 | ❌ |
| Q13c 从库台账 DONE=11 | 表不存在 | ❌ |
| Q13d 从库 `sys_config` 31 / `tpl_template` 3 | 表不存在 | ❌ |
| Q13e ★ schema 来源证明（从库日志无 initdb.d 执行） | **无 initdb.d 执行痕迹** | ✅ |
| Q13f 复制账号存在且具 `REPLICATION SLAVE` 权限 | `keimai_repl` 存在、`caching_sha2_password` | ✅ |
| 从库 `read_only=ON` | 1 / 1 | ✅ |

→ **8 条 FAIL 全部由「复制链路未建立」派生**，根因唯一 = D-I。

### 3.7 §16.3 C6/C7 fail-closed 判据（附加）

| 断言 | 实测 | 判定 |
|---|---|---|
| C6 主库 healthy ⇒ 迁移完整（37 表 + 台账 11） | healthy 且 37 表 + 台账 11 | ✅ |
| C7 半迁移不掩盖 | 主库 healthcheck 含迁移完整性判据（逐名校验 37 表），**故意破坏产物即 unhealthy** → 应用因 `depends_on: service_healthy` 不启动 | ✅（判据已在 compose 中落地） |

---

## 4. D-I 详解：复制链路建不起来的根因

### 4.1 现象

两台从库均：
```
Replica_IO_Running: Connecting
Last_IO_Errno: 2061
Last_IO_Error: Error connecting to source 'keimai_repl@mysql-master:3306'. This was attempt 31/3600,
  Message: Authentication plugin 'caching_sha2_password' reported error: Authentication requires secure connection.
Get_Source_Public_Key: 0
```
`replica-init` 日志却报「动作 3 完成：mysql-replica-1 已 CHANGE MASTER TO + START REPLICA」，随后卡在「动作 4：等待从库追平（最长 300s）」。

### 4.2 根因（已定位到行）

| 位置 | 现状 | 问题 |
|---|---|---|
| `deploy/mysql/init-replica/replica-init.sh:102` | `CREATE USER IF NOT EXISTS 'keimai_repl'@'%' IDENTIFIED BY '...';` | 未指定插件 → 落 `caching_sha2_password`（MySQL 8 默认），而 `SHOW VARIABLES` 证实该账号插件即 `caching_sha2_password` |
| `deploy/mysql/init-replica/replica-init.sh` 的 `CHANGE MASTER TO` | 无 `GET_SOURCE_PUBLIC_KEY=1`、无 SSL 选项 | 从库 IO 线程以**明文**连接，主库要求 `caching_sha2_password` 的安全通道 → 认证直接失败 |

### 4.3 建议修法（三选一，均为本报告已验证路径）

- **(a) 推荐**：`CHANGE MASTER TO` 追加 `GET_SOURCE_PUBLIC_KEY=1`（保留 `caching_sha2_password`，走 RSA 公钥交换，无需 TLS 配置）。
- **(b)** `CREATE USER ... IDENTIFIED WITH mysql_native_password BY '...'`（MySQL 8.0 可用，8.4 起已移除，不建议作为长期方案）。
- **(c)** 为复制通道启用 TLS（`SOURCE_SSL=1` + `SOURCE_CA_FILE`）——主库已默认开启 TLS，但需配套证书与 `SOURCE_SSL_VERIFY_SERVER_CERT`。

---

## 5. D-J / D-K / D-L 详解：3 处验收脚本假判

### 5.1 D-J：半同步断言假 FAIL（`b-group-verify.sh:692,694`）

脚本查 `information_schema.global_variables`。**该表在 MySQL 8.0 已被移除**：
```
SELECT VARIABLE_VALUE FROM information_schema.global_variables WHERE ...;
→ ERROR 1109 (42S02): Unknown table 'GLOBAL_VARIABLES' in information_schema
```
而实际状态是**正确的**：
```
SHOW VARIABLES LIKE 'rpl_semi_sync_master_enabled'  → ON
SELECT VARIABLE_VALUE FROM performance_schema.global_variables WHERE ...  → ON
information_schema.plugins: rpl_semi_sync_master = ACTIVE
```
→ **正解：把 `information_schema.global_variables` 换成 `performance_schema.global_variables`**（两处）。

### 5.2 D-K：replica-init 退出码假 PASS（`b-group-verify.sh:671-683`）

脚本读 `docker inspect -f '{{.State.ExitCode}}'`。**对仍在运行的容器，`.State.ExitCode` 恒为 0**（进程尚未退出）→ 脚本打印「mysql-replica-init 执行成功（exit 0）」，而此时容器仍是 `Up`、链路仍是 `Connecting`。

→ **正解**：等待容器退出后再读退出码（`docker wait <cid>` 或轮询 `State.Status` 直到 `exited`），并额外断言从库 `Replica_IO_Running=Yes`。当前该假 PASS 会**掩盖** D-I 这类真实故障。

### 5.3 D-L：表名提取假 FAIL（`b-group-verify.sh:345-347`）

脚本用 `grep -hoiE 'CREATE TABLE[[:space:]]+(IF NOT EXISTS[[:space:]]+)?[a-z_]+' "${MIGRATION_DIR}"/*.sql "${BASELINE_FILE}"` 提取表名。**未剥离 SQL 注释**，而基线脚本第 62 行是一条注释：
```
--   全部 CREATE TABLE IF NOT EXISTS：重跑不丢存量数据（§16.1.4 明确不 DROP）。
```
`CREATE TABLE IF NOT EXISTS` 之后是中文冒号，`[a-z_]+` 匹配不上 → 正则**回溯**到可选组为空 → `[a-z_]+` 匹配到 `if` → 表名集合多出 `if` → 报「迁移声明但库中缺失的表: if」。

→ **正解**（本报告已验证，剥离注释后提取结果与库内**完全一致**）：
```
cat ${MIGRATION_DIR}/*.sql ${BASELINE_FILE} \
  | sed 's/--.*$//' \
  | grep -oiE 'CREATE TABLE[[:space:]]+(IF NOT EXISTS[[:space:]]+)?`?[a-z_]+`?' \
  | awk '{print $NF}' | tr -d '`' | tr 'A-Z' 'a-z' | sort -u
→ 提取 37 张，与 information_schema 的 37 张双向差集均为空
```

---

## 6. 自动化断言脚本（§16.4 全量重写）

`tests/verify_bgroup_execution.py`（仅标准库、可重复运行、支持 `--compose` / `--json` / `--allow-rerun`）

| 分组 | 覆盖 |
|---|---|
| 静态契约 | §16.1.5 基线脚本 15 项声明 + 基线列数（12/8）+ 零外键 + InnoDB + 排序规则 + 3 类模板种子；§16.3.3 入口（SOURCE=10 / `KM_MIGRATE_ABORT` / `KM_MIGRATE_OK` / preflight / 排除 rollback-only / 禁止 `--force`） |
| §16.4.1 | Q1 / Q1b / Q1c（36 业务表逐名 + BASE TABLE=37 + 无多余表） |
| §16.4.2 | Q2（核心 16 条：存在 + **列数** + **唯一性**）/ Q2b（全量 35，**建议项**不计入退出码）/ Q2c（负向 `uk_type`） |
| §16.4.3 | Q3 ~ Q9 |
| §16.4.4 | Q10 / Q10b / Q10c（9 个字段级子项）/ Q10d / Q10e |
| §16.4.5 | Q12（重跑入口 = 预期拒绝 + 状态零变化） |
| §16.4.6 | Q13a ~ Q13f |
| §16.3 C6/C7 | fail-closed 判据（healthy ⇒ 迁移完整；unhealthy ⇒ 应用未起） |
| 宿主隔离 | 宿主 MySQL 9.4 只读核对 |

**D-G 口径落实**：唯一性用 `COUNT(DISTINCT index_name)` + `NON_UNIQUE=0`；索引列数才用 `COUNT(*)` —— 二者严格分离。

### 6.1 QA 自身缺陷的自修记录（均为我的问题，已自修并重跑，非源码缺陷）

| # | 我自己的 bug | 现象 | 修法 |
|---|---|---|---|
| 1 | 静态列计数器用 `" KEY " in upper` 启发式排除索引 | `id BIGINT PRIMARY KEY AUTO_INCREMENT` 被误判为索引定义 → 少算 1 列（`verification_record` 11/12、`task` 7/8）→ **误报基线缺陷** | 改为**仅按行首关键字**判定列/索引；修后 12/12、8/8 全 PASS |
| 2 | `mysql --batch` 把 SQL NULL 渲染成字面量 `'NULL'` | 无法区分「无 DEFAULT」与「默认值为字符串 NULL」→ 误报 6 条基线检查点失败 | 额外取 `COLUMN_DEFAULT IS NULL` 布尔列判定 |
| 3 | 「入口禁止 `--force`」对整文件做子串匹配 | 命中注释行「★ 禁止 `--force`…」→ **自伤式误报** | 只扫描**非注释可执行行** |
| 4 | Q13f 用 `user LIKE 'REPL%'` 匹配复制账号 | 实际账号是 `keimai_repl`（前缀不匹配）→ 误报 | 改为按 `.env` 的 `REPL_USER` 精确匹配 |
| 5 | 台账表不存在时 Q12 / C6 抛异常 | fail-closed 判据被误判成 **SKIP**（漏报「半迁移却 healthy」） | 改为容错标量（`N/A`），并让 C6 明确判 **FAIL** |
| 6 | Q7 `tpl_change_log MIGRATE` 按固定 3 判定 | 回滚演练重跑正向迁移会累加 → 误报 | 加注说明「累计值，=3 仅适用于首次迁移后的干净库」 |

---

## 7. 环境红线核对（第二轮，全部通过）

| 红线 | 核对 | 结果 |
|---|---|---|
| 宿主 MySQL 9.4 零接触 | 全程 `docker compose exec`；核对为**纯文件系统只读**（`E:\mysql\Data`） | ✅ 未写入任何字节 |
| 宿主 3306 未被占用/改动 | compose 中 mysql 仅 `expose` 不 `ports` | ✅ |
| 11 个业务库仍在 / 无新增 `keimai` | 目录列举：11/11 齐全，**无 `keimai` 目录** | ✅ |
| 不改受保护文件 | 我仅改 `tests/verify_bgroup_execution.py`（QA 交付物）与新增本报告 | ✅ |
| 不打印明文密钥 | 口令一律经 `MYSQL_PWD` 环境变量；输出无明文 | ✅ |
| 不用 git | 未执行任何 git 命令 | ✅ |
| `%TEMP%/tmp.*` 留档目录保留 | 未清理 | ✅ |

> 上一轮遗留的 QA 绕行空目录 `deploy/mysql/init/migrations/` **已被工程师移除**（改用扁平化挂载修法）→ 工作区已恢复干净，无需主理人再裁决。

---

## 8. Known Issues 清单

### A. 必须由工程师修（阻塞 M1）

| ID | 问题 | 位置 | 建议修法 |
|---|---|---|---|
| **D-I** | 复制链路建不起来（`caching_sha2_password` + 无 `GET_SOURCE_PUBLIC_KEY`） | `deploy/mysql/init-replica/replica-init.sh:102` + `CHANGE MASTER TO` | `CHANGE MASTER TO` 追加 `GET_SOURCE_PUBLIC_KEY=1`（推荐）/ `IDENTIFIED WITH mysql_native_password` / 复制通道启用 TLS |
| **D-J** | 半同步断言查不存在的 `information_schema.global_variables` → 假 FAIL | `b-group-verify.sh:692,694` | 换 `performance_schema.global_variables` |
| **D-K** | replica-init 退出码读运行中容器的 `.State.ExitCode` → 假 PASS、掩盖真实故障 | `b-group-verify.sh:671-683` | `docker wait` 后再读退出码；并断言从库 `Replica_IO_Running=Yes` |
| **D-L** | 表名提取未剥离 SQL 注释 → 假 FAIL | `b-group-verify.sh:345-347` | 先 `sed 's/--.*$//'` 再 grep（已验证提取结果=37，与库内双向零差集） |

### B. 需架构师对账（不阻塞工程）

| ID | 问题 |
|---|---|
| **D-M** | §16.4.2 的 35 条索引清单 vs 实现不一致：清单含 `tpl_change_log.idx_transfer_batch`，实现为 `idx_operator` + `idx_template_time`（清单未列）。请确认是清单写错还是实现漏建 |

### C. 环境限制（BLOCKED，不路由 Engineer）

| ID | 问题 |
|---|---|
| E-1 | 本机无 GitLab Runner → `ci` 项 BLOCKED（EXITCODE=2），8 个 stage 全通过 |

### D. 已登记可接受

| ID | 说明 |
|---|---|
| C-1 | `kg_bgroup_verify` 的 `%TEMP%/tmp.*` 留档目录 —— 有意保留证据的设计 |
| C-2 | Q7 `tpl_change_log MIGRATE` 计数随回滚演练累加 —— 非幂等计数，规格 "=3" 仅适用于干净库；已在校验脚本加注 |
| C-3 | Q2b 为**建议项**，未通过不计入退出码（WARN） |

---

## 9. M1 / T-04 裁决（第二轮）

### ① B 组 6 项现在的判定

`migration` **FAIL**（验收脚本缺陷 D-L，**非实现缺陷**）· `ddl` **PASS** · `sha2` **PASS** · `replication` **FAIL**（D-I 真实缺陷 + D-J 脚本缺陷）· `rollback` **PASS** · `ci` **BLOCKED**（无 Runner）

### ② M1 能否宣告通过？能否放行 T-04？

> ## **M1：❌ 仍不能宣告通过。**
> ## **T-04：❌ 仍不能放行。**

**依据（与第一轮相比，差距已大幅收窄）**：

**已达成（本轮实测）**：
- ✅ D-A 修复：嵌套只读挂载 → 扁平化 `/docker-entrypoint-initdb.d-migrations`，容器可正常创建
- ✅ D-B 修复：`--plugin-load-add=semisync_master.so` + healthcheck `SET GLOBAL`，mysqld 正常启动
- ✅ D-C 修复：`00_v1_baseline.sql` 落地，7 张 V1.0 基线表就位，`KM_MIGRATE_OK` 输出
- ✅ D-D 修复：逐条后置断言 + 台账，失败可精确定位
- ✅ D-E 修复：哨兵 `resolve-hostnames yes`，3 哨兵正常认主
- ✅ D-F 修复：故障转移改用 `docker pause`，实测 33s 完成 `+switch-master`
- ✅ C6 fail-closed：主库 healthcheck 含 37 表逐名校验，半迁移库不会变 healthy
- ✅ Q1~Q10e、Q12 全部通过；`ddl`/`sha2`/`rollback` 三项 **EXITCODE=0**

**未达成（阻塞项）**：
- ❌ **D-I**：复制链路建不起来 → §16.2 的从库裁决**未闭环**，Q13a~Q13d 全 FAIL，从库无 schema
- ❌ **D-J / D-K / D-L**：验收脚本仍有 3 处假判 → **`replication` 与 `migration` 两项在实现正确时仍会判 FAIL**；且 D-K 的假 PASS 会**掩盖** D-I 这类真实故障。当前验收脚本**仍不具备判「PASS」的能力**

**结论**：M1 的「迁移编排」侧已基本达标（这是本轮最大进展），但**高可用复制侧未达标 + 验收工具自身仍有假判**。两者任一未闭环，M1 都不应宣告通过。

**放行 T-04 的最小剩余前置**：
1. 工程师修 **D-I**（复制链路）—— 这是唯一剩余的真实实现缺陷
2. 工程师修 **D-J / D-K / D-L**（验收脚本 3 处假判）
3. 架构师对账 **D-M**（索引清单）
4. QA 复跑：`bash deploy/scripts/b-group-verify.sh all` 要求 **EXITCODE=0**（`ci` 因无 Runner 仍为 2，需单独豁免说明）；`python tests/verify_bgroup_execution.py` 要求 **FAIL=0**

---

## 10. 复现步骤

```bash
# 0) 引擎就绪、无容器
docker version --format '{{.Server.Version}}|{{.Server.Os}}'
docker ps -a --format '{{.Names}}'; docker volume ls -q

# 1) migration（唯一带 PURGE 的项）
KG_BGROUP_PURGE=1 bash deploy/scripts/b-group-verify.sh migration

# 2) 其余 5 项一律不带 KG_BGROUP_PURGE
bash deploy/scripts/b-group-verify.sh ddl
bash deploy/scripts/b-group-verify.sh sha2
bash deploy/scripts/b-group-verify.sh replication
bash deploy/scripts/b-group-verify.sh rollback
bash deploy/scripts/b-group-verify.sh ci

# 3) 独立门禁（§16.4 全量 111 条断言）
python tests/verify_bgroup_execution.py

# 注意：不要在脚本运行期间编辑 b-group-verify.sh ——
# bash 按字节偏移读取脚本，运行中改写会导致执行错乱（本轮曾观测到一次假失败）。
```
