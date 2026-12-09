# KeiMai CRM V2.1 —— M1 / B 组真实环境验证执行报告

| 项目 | 内容 |
|---|---|
| 执行人 | Edward（QA 工程师，software-qa-engineer-2） |
| 执行日期 | 2026-11-16 |
| 执行环境 | Docker Engine 29.9.2 / linux；镜像 mysql:8.0(8.0.46)、redis:7.2-alpine(7.2.17)、node:22-alpine 等本地已有 |
| 验证脚本 | `deploy/scripts/b-group-verify.sh`（777 行，工程师 D-1 修复后版本） |
| 自动化断言脚本 | `tests/verify_bgroup_execution.py`（本轮新建，标准库，可重复运行） |
| 宿主 MySQL 9.4 | **零接触**（详见 §9 红线核对） |

---

## 1. 结论摘要（TL;DR）

**B 组 6 项当前判定：PASS=0 / FAIL=4 / BLOCKED=2 —— 无一 PASS。M1 不能宣告通过，T-04 不能放行。**

本轮真跑不仅暴露了 D-3 之外的**多个阻断级缺陷**，更关键的是发现 **D-3 本身不是缺陷**：MySQL 8.0.46 官方镜像的 initdb.d 批处理模式**确实支持 `SOURCE`**，11 个脚本的加载机制成立。真正的阻断点在别处（V1.0 基线缺失 + mysql 客户端遇错即中止整批）。

**路由判定：`ROUTE: Engineer`**（5 项阻断级缺陷全部落在 `docker-compose.yml` / initdb.d 设计 / 验收脚本断言方法上，无一属于环境限制）。

| # | 缺陷 | 位置 | 级别 | 性质 |
|---|---|---|---|---|
| D-A | 只读父挂载下嵌套 bind mount → 容器无法创建 | `docker-compose.yml:67-68` | **阻断** | 代码/配置缺陷 |
| D-B | `--rpl_semi_sync_master_enabled=1` 使 mysqld 直接 Abort | `docker-compose.yml:61` | **阻断** | 代码/配置缺陷 |
| D-C | initdb.d 入口缺 V1.0 基线，`SOURCE#2` 必失败 | `deploy/mysql/init/01_keimai_migrations.sql:13-22` | **阻断** | 设计缺陷 |
| D-D | mysql 客户端遇错即中止整批 SOURCE，后续 8 个脚本静默不执行 | 同上（放大 D-C） | **阻断（放大器）** | 行为放大 |
| D-E | Redis 7.2 Sentinel 拒绝主机名 monitor → 3 个哨兵全部崩溃重启 | `docker-compose.yml:160,179,198` | **阻断** | 代码/配置缺陷 |
| D-F | 主故障转移 `-failover-abort-no-good-slave`，90s 内不产生新主 | `docker-compose.yml:129,142,160` + `b-group-verify.sh:558` | **阻断** | 配置 + 脚本方法缺陷 |
| D-G | 唯一索引断言用 `COUNT(*)`，多列唯一索引必然误判 FAIL | `b-group-verify.sh:354-362` | **高（潜伏）** | 脚本缺陷 |

> D-G 是**潜伏的假阴性**：即使 D-A~D-F 全部修好，`ddl` 项仍会在 `uk_current` / `uk_month_sales_version` 上判 FAIL（实测这两个索引各有 **3 列**，`information_schema.statistics` 每列一行 → `COUNT(*)=3`，而脚本期望 `"1"`）。本轮自动化断言脚本已用 `COUNT(DISTINCT index_name) AND non_unique=0` 修正，实测由 FAIL 转 PASS。

---

## 2. 环境红线核对（全部通过）

| 红线 | 核对方式 | 结果 |
|---|---|---|
| 宿主 MySQL 9.4 一个字节都不能碰 | 全程只用 `docker compose exec mysql-master`；核对为**纯文件系统只读**（`E:\mysql\Data` 目录列举） | ✅ 未写入任何字节 |
| 宿主 3306 不得被占用或改动 | `netstat -ano` → 3306 由 PID 6180（mysqld）持有；compose 中 mysql 仅 `expose` 不 `ports` | ✅ 无 docker-proxy 占用 |
| 那 11 个库仍在 / 无新增 `keimai` 库 | `E:\mysql\Data` 下 11 个业务库目录齐全（bizwing…zzff），**无 `keimai` 目录** | ✅ 11/11 完好 |
| 不改 `docs/**`、11 个迁移 `.sql`、`database.config.ts`、`docker-compose.yml`、`.env`、证书、`b-group-verify.sh` | 见 §8「工作区改动清单」 | ✅ 全部未改（仅新增 1 个空目录 + 2 个测试交付文件） |
| 不打印明文密钥 | 报告与脚本输出口令一律经 `MYSQL_PWD` 环境变量传递，不进 argv / 不进日志；哨兵口令输出已 `<REDACTED>` | ✅ |
| 不用 git | 全程未执行任何 git 命令 | ✅ |
| `kg_bgroup_verify` 的 43 个 `%TEMP%/tmp.*` 留档目录保留 | 未清理 | ✅ |
| 禁止 `New-Object -ComObject` / `wsl.exe` / `Start-Process` 拉 GUI | 未使用 | ✅ |

---

## 3. D-1 修复的独立复验（不采信工程师自评）

工程师自报：`ddl` 由 EXITCODE=1/274s → EXITCODE=2/1~2s；`all` → EXITCODE=2/111s。本人独立复跑：

### 3.1 `ddl` 单独跑（引擎就绪、容器未起）

```
PRE-STATE containers: (none=empty)
  [BLOCKED] 服务 mysql-master 未启动（容器不存在），请先 docker compose up -d mysql-master
  合计 1 项：PASS=0 FAIL=0 BLOCKED=1 SKIPPED=0
===EXITCODE=2===  ===ELAPSED=1s===
```

✅ **EXITCODE=2、耗时 1s（不是 274s）、文案含「未启动」、汇总含「需先启动依赖服务再重跑」** —— D-1 修复属实。

### 3.2 `all` 跑（引擎就绪、容器未起）

```
migration      BLOCKED   initdb.d 仅在空数据卷执行；需 KG_BGROUP_PURGE=1 …
ddl            BLOCKED   服务 mysql-master 未启动（容器不存在）…
sha2           SKIPPED   前置未满足：mysql-master 未启动
rollback       SKIPPED   前置未满足：mysql-master 未启动
replication    SKIPPED   前置未满足：mysql-master 未启动
ci             BLOCKED   本机无 GitLab Runner，pipeline 绿灯无法闭环…
  合计 6 项：PASS=0 FAIL=0 BLOCKED=3 SKIPPED=3
===EXITCODE=2===  ===ELAPSED=24s===
```

✅ SKIPPED 分类生效、「需先启动依赖服务再重跑」提示存在、**总耗时 24s（其中 ci 项自身 ~20s），无任何 240s 空等**。

---

## 4. B 组 6 项逐项结果

### 4.1 两层执行口径说明

- **第 1 层（as-committed）**：直接用仓库 `docker-compose.yml` 运行 —— 这是**权威判定口径**。
- **第 2 层（QA harness）**：因 D-A/D-B 使 mysql-master **根本无法启动**，第 1 层无法覆盖到迁移逻辑本身。为把「编排缺陷」与「迁移逻辑缺陷」**分离**，本人在 TEMP 下用 QA 侧修正副本（仅修 D-A/D-B 两处）+ PATH shim 运行同一份 `b-group-verify.sh`，**仓库文件零改动**。该层结果用于定位第 2 序缺陷，**不能替代第 1 层判定**。

### 4.2 逐项结果表

| 项 | 第 1 层（as-committed）EXITCODE / 耗时 | 第 2 层（QA harness）EXITCODE / 耗时 | 最终判定 | 关键证据 |
|---|---|---|---|---|
| `migration` | **1** / 2s（首次，D-A）→ **1** / 295s（绕开 D-A 后，D-B 致 240s 健康超时） | **1** / 24s | **FAIL** | initdb.d 在 `SOURCE#2` 中止，仅建出 24/32 表 |
| `ddl` | **2** / 1s（容器未起，前置闸正确） | **1** / 3s | **FAIL** | `SHOW CREATE TABLE tpl_template` 失败（表不存在） |
| `sha2` | 同上 → BLOCKED | **1** / 2s | **FAIL** | `tpl_template_migration_snapshot` 不存在 |
| `replication` | 同上 → BLOCKED | **1** / 7s | **FAIL（脚本）/ BLOCKED（QA 裁决，见 §7）** | MySQL 复制链路为空集（文档已声明的编排缺口）；Redis 侧见 D-E/D-F |
| `rollback` | 同上 → BLOCKED | **1** / 3s | **FAIL** | `km_rollback_v1_templates` 存储过程不存在 |
| `ci` | **2** / 35s | **2** / 35s | **BLOCKED（正确判定）** | 8 个 stage 全通过；无 GitLab Runner → 绿灯无法闭环 |

**汇总：PASS=0 / FAIL=4 / BLOCKED=2。**

### 4.3 `migration` 的两段失败（as-committed 实测）

**第 1 次（2s 失败 = D-A）**

```
[FAIL] docker compose up -d mysql-master 失败
```
底层错误（`%TEMP%/tmp.L7WIj6DBxz/up-master.log`）：
```
Error response from daemon: failed to create task for container: failed to create shim task:
OCI runtime create failed: runc create failed: unable to start container process:
error during container init: error mounting
"/run/desktop/mnt/host/f/works/CRM/apps/api/src/migrations" to rootfs at
"/docker-entrypoint-initdb.d/migrations": create mountpoint for
/docker-entrypoint-initdb.d/migrations mount: make mountpoint
"/docker-entrypoint-initdb.d/migrations": mkdirat
/var/lib/docker/overlay2/.../merged/docker-entrypoint-initdb.d/migrations: read-only file system
```

**根因隔离实验（4 组对照，仓库零改动）**

| 实验 | 父挂载 | 嵌套挂载 | 预置挂载点目录 | 结果 |
|---|---|---|---|---|
| A（仓库真实路径） | `:ro` | `:ro` | 否 | ❌ `read-only file system` |
| B（纯 tmp 目录） | `:ro` | `:ro` | 否 | ❌ `read-only file system`（**与仓库路径无关**） |
| C（纯 tmp 目录） | `:rw` | `:ro` | 否 | ✅ 成功 |
| D（纯 tmp 目录） | `:ro` | `:ro` | **是** | ✅ 成功 |

→ **根因：runc 必须在已被只读 bind 的父挂载内 `mkdirat` 出子挂载点 → EROFS。与 Docker Desktop、与镜像源、与路径均无关。**
修复选项：① 父挂载改 `:rw`（会在工作区留下 `deploy/mysql/init/migrations/` 空目录）；② 扁平化嵌套（migrations 挂到 `/docker-entrypoint-initdb.d-migrations`，并同步改 `01_keimai_migrations.sql` 的 10 条 SOURCE 路径）；③ 逐文件挂载 11 次；④ 构建期把 migrations 拷进 init 目录。**推荐 ②**（无工作区副作用）。

**第 2 次（295s 失败 = D-B）**

绕开 D-A 后容器可创建，但 mysqld 反复 Abort：
```
[ERROR] [MY-000067] [Server] unknown variable 'rpl_semi_sync_master_enabled=1'.
[ERROR] [MY-010119] [Server] Aborting
...
[FAIL] mysql-master 容器存在但在 240s 内未变为 healthy（最后状态=unhealthy）
```
`--rpl_semi_sync_master_enabled` 是**插件变量**，MySQL 8.0 在插件加载前解析命令行选项时不认识它 → 直接 Abort（`mysql:8.0` 镜像内确有 `semisync_master.so`）。

**已验证的修法**：
```
--plugin-load-add=semisync_master.so      → 服务正常启动
SET GLOBAL rpl_semi_sync_master_enabled=1;  → 生效（实测返回 1）
```
> 注意：`--plugin-load-add=semisync_master.so --rpl_semi_sync_master_enabled=1` **仍然失败**（实测 `unknown variable`），该变量必须在插件加载后用 `SET GLOBAL` 设置。

---

## 5. ★ D-3 判定（本轮最关键的未知项）—— 明确结论

### 5.1 结论

> **`SOURCE` 机制被 MySQL 8.0.46 官方镜像的 initdb.d 批处理模式完全支持，且确实加载了脚本。**
> **D-3 不是缺陷，无需重做为 `.sh` 备选方案。**

**决定性证据**（容器内 `docker compose logs mysql-master` 原文）：
```
[Note] [Entrypoint]: /usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/01_keimai_migrations.sql
ERROR 1146 (42S02) at line 24 in file: '/docker-entrypoint-initdb.d/migrations/V2.1__alter_v1_tables.sql': Table 'keimai.sys_user' doesn't exist
```

判读：
1. `running /docker-entrypoint-initdb.d/01_keimai_migrations.sql` —— initdb.d 确实执行了唯一入口文件。
2. 错误信息的格式 `at line 24 in file: '<绝对路径>'` **只由 mysql 客户端的 `source` 命令处理器产生**（普通 SQL 错误不会有 `in file:` 字段、更不会带行号）。**这直接证明 mysql 客户端解析并执行了 `SOURCE` 指向的文件**。
3. 行号 `24` 指向 `V2.1__alter_v1_tables.sql` 内部（该文件第 24 行正是 `ALTER TABLE sys_user`），证明文件被**逐行加载**而非被忽略。

### 5.2 但存在两点必须澄清的偏差

| 项 | 任务书表述 | 实测事实 |
|---|---|---|
| 加载了几个脚本 | 「是否真正加载了 11 个脚本」 | 入口共 **10 条 SOURCE**（10 个 forward 脚本）；第 11 个 `V2.1.1__rollback_v1_templates.sql` 是 **rollback-only，被设计显式排除**（`database.config.ts:114-118` `forward:false`；静态核对亦断言其不在入口内）。故「11 个全部加载」不符合设计意图，正确口径是「10 个 forward 全部加载 + 1 个 rollback 保持排除」。 |
| 是否全部生效 | 「10 条 SOURCE 全部生效」 | ❌ **仅第 1 条生效**。第 2 条在 `line 24` 失败，**mysql 客户端默认遇错即中止整批输入** → 第 3~10 条 SOURCE **静默未执行**。 |

### 5.3 实测：initdb.d 后的库内实际状态

- 容器内 `keimai` 库实际建成 **24 张表**（正好等于 `V2.1__create_increment_tables.sql` 的建表集合）。
- 缺失 8 张：`tpl_template`、`tpl_template_migration_snapshot`、`tpl_change_log`、`tpl_attachment`、`tpl_favorite`、`tpl_private_access_grant`（来自 SOURCE #4/#5，均未执行）+ V1.0 基线表（`sys_user` 等）。

### 5.4 D-C 的根因（这才是真正的阻断点）

- `docs/ddl/V2.1_increment.sql:15` 明确声明：**「前置：V1.0 基线表（技术文档 V1.0 第 8 章）已存在。」**
- 但 V1.0 基线建表 DDL **只以 Markdown 形式存在于 `docs/技术文档.md:607`（`CREATE TABLE sys_user (`），全仓没有任何可执行的基线脚本**（`apps/api/src/migrations/` 11 个文件全是 V2.1/V2.1.1/V2.1.2 增量；`docs/ddl/` 仅 1 个索引文档）。
- 而 `deploy/README.md:50` 却宣称：「容器首次启动时的自动迁移由 `deploy/mysql/init/01_keimai_migrations.sql` **单一入口完成**」。
- → **矛盾**：在**空数据卷**这一 README 承诺的场景下，入口必然在 SOURCE#2 失败。

**修复方向（需架构师拍板，QA 不代决）**：二选一
- **(a) 补齐可执行的 V1.0 基线**：把 `docs/技术文档.md` 第 8 章的基线 DDL 落成 `V1.0__baseline.sql` 之类的真实脚本，作为 SOURCE#0 置于入口最前，并同步纳入 `database.config.ts` 的 `MIGRATION_FILES`（注意红线：`database.config.ts` 顺序常量由主理人派单修改）。
- **(b) 修正文档口径**：README 改为「initdb.d 只跑 V2.1 增量，首次部署前需先由运维导入 V1.0 基线」，并让 `b-group-verify.sh` 的 `migration` 项先落基线再验增量。

---

## 6. Redis 侧证据与 D-E / D-F 根因

### 6.1 D-E：哨兵根本起不来（as-committed）

```
keimai-mysql-master … | redis-sentinel-1-1  | *** FATAL CONFIG FILE ERROR (Redis 7.2.17) ***
                       |                     | Reading the configuration file, at line 2
                       |                     | >>> 'sentinel monitor keimai-master redis-master 6379 2'
                       |                     | Can't resolve instance hostname.
                       |                     | 1:X … # Failed to resolve hostname 'redis-master'
```
→ `crm-redis-sentinel-1/2/3` 三者全部 `Restarting (1)` 无限重启。**Redis 7.2 默认 `resolve-hostnames no`，不接受主机名形式的 monitor 地址，且解析失败直接 FATAL（不是降级告警）。**

**已验证修法**：在 `docker-compose.yml:160,179,198` 的 `printf` 模板中追加 `\nsentinel resolve-hostnames yes` → 3 个哨兵正常启动，`SENTINEL get-master-addr-by-name keimai-master` 三者一致返回主节点地址。

> 补充证据：容器内 DNS 解析正常（`getent hosts redis-master` → `172.18.0.3 redis-master`），**不是网络或 DNS 问题**，是 Redis 7.2 的配置语义问题。

### 6.2 D-F：主故障转移 90s 内不产生新主

**实测（QA harness + D-E 修好 + `down-after-milliseconds 30000`）**：
```
# +sdown master keimai-master 172.18.0.3 6379
# +try-failover master keimai-master 172.18.0.3 6379
   → 149s 内无 +promoted-slave / 无 +switch-master
```
首次（`down-after-milliseconds 5000`）时哨兵明确报错：
```
# +failover-state-select-slave master keimai-master 172.18.0.3 6379
# -failover-abort-no-good-slave master keimai-master 172.18.0.3 6379
```
且两个从库在同一毫秒被标记 `+sdown slave`，此后持续抖动（`-sdown` → `+sdown` 反复）。
**但两个从库实际是活的**：在哨兵容器内实测 `PING` → `PONG`、`INFO replication` → `role:slave master_link_status:down`。

**根因隔离（4 组对照实验）**

| 实验 | 从库指向主库的方式 | 主故障注入方式 | `down-after` | 结果 |
|---|---|---|---|---|
| E1 | 主机名 `--replicaof redis-master` | `docker compose stop` | 5000 | ❌ `-failover-abort-no-good-slave` |
| E2 | 主机名 `--replicaof redis-master` | `docker compose stop` | 30000 | ❌ 卡在 `+failover-state-select-slave`（149s） |
| E3 | **IP** `--replicaof 172.18.0.12` | `docker stop` | 30000 | ✅ **32s 成功**（`+promoted-slave` → `+switch-master`） |
| E4 | 主机名（compose 拓扑） | **`docker pause`**（容器存活、DNS 保留） | 30000 | ✅ **33s 成功**（`+switch-master`） |

**结论**：阻断因子是**基于主机名的寻址 + 容器停止时 Docker 内嵌 DNS 移除该别名**（E1/E2 失败 vs E4 成功，同为主机名寻址、仅故障注入方式不同）；`down-after-milliseconds 5000`（Redis 默认 30000）是**加剧因素**（主库与从库在同一毫秒被判 s_down，从库随即被跳过 → 无可提升节点）。

**修复建议（已实证）**：
- 首选（E4，改动最小）：`b-group-verify.sh:558` 把 `compose stop redis-master` 换成 **`docker pause`** 模拟主故障（容器存活 → DNS 保留）→ 实测 33s 完成切换。
- 更稳（E3）：compose 为 redis-master 固定 IP（自定义网段 + `ipv4_address`），哨兵与从库一律引用该 IP。

### 6.3 MySQL 复制链路：文档已声明的编排缺口（**不路由 Engineer**）

按任务书口径分别取证：

| 取证项 | 结果 |
|---|---|
| (a) 从库容器是否 healthy 且 `read_only=ON` | ✅ `keimai-mysql-replica-1/2` 均 `Up (healthy)`；`@@global.read_only = 1`（两台均是） |
| (b) `SHOW REPLICA STATUS` 是否为空集 | ✅ **空集**（无任何行；`SHOW REPLICA STATUS\G` 无输出） |
| (c) 判定 | **文档已声明的编排缺口** —— `deploy/README.md:44`：「主从复制链路（CHANGE MASTER TO / GTID 自动定位）与 Sentinel 配置文件在生产环境由运维初始化脚本补齐；Compose 文件只定义服务与网络边界」。README 并未声称该链路已就绪，故**不判为源码缺陷** |

补充事实：两台从库**未挂载 initdb.d**（`docker-compose.yml:84-85,102-103` 只挂数据卷），即使 MySQL 侧修好，从库也无 `keimai` schema，无法直接承接复制 —— 建议架构师在 T-04 前明确从库的初始化/追平方案。

---

## 7. CI 项证据（`ci`，EXITCODE=2，35s）

`.gitlab-ci.yml` 各 stage 的**本地等价执行逐条输出**：

| Stage | 等价命令 | 结果 |
|---|---|---|
| ts_lint | `pnpm lint` | ✅ 通过 |
| prettier_check | `pnpm exec prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"` | ✅ 通过 |
| ts_typecheck | `pnpm typecheck` | ✅ 通过 |
| ts_unit_test | `pnpm test` | ✅ 通过 |
| ts_build | `pnpm build` | ✅ 通过 |
| compose_config | `docker compose --env-file .env -f docker-compose.yml config --quiet` | ✅ 通过 |
| android_static_check | `sh gradlew :app:ktlintCheck :app:detekt`（合并执行） | ✅ 通过 |
| android_unit_test | `sh gradlew :app:testDebugUnitTest`（合并执行） | ✅ 通过 |
| android_build | `sh gradlew :app:assembleDebug`（合并执行） | ✅ 通过 |
| **pipeline 绿灯** | 需 GitLab Runner | ⛔ **BLOCKED**（本机无 `gitlab-runner`） |

> `ci` 项判 **BLOCKED（EXITCODE=2）** 是**正确的如实判定**，不是失败。**注意**：`compose_config` 通过仅说明 compose **语法**合法，不反映 §4.2 的运行期缺陷。

---

## 8. 工作区改动清单（红线核对）

| 文件/目录 | 改动 | 说明 |
|---|---|---|
| `tests/M1_bgroup_execution_report.md` | **新增** | 本报告 |
| `tests/verify_bgroup_execution.py` | **新增** | 自动化断言脚本 |
| `deploy/mysql/init/migrations/` | **新增空目录** | **QA 绕行产物**：只读父挂载下无法 mkdirat 子挂载点（D-A）。仅创建空目录，不含任何文件；nested bind 会将其遮蔽为 `apps/api/src/migrations` 真实内容。工程师若采用「扁平化嵌套」修法，可 `rmdir deploy/mysql/init/migrations` 移除；若采用「父挂载改 :rw」，该目录会被 Docker 自动创建，可保留。**QA 未清理，等主理人决定。** |
| `docker-compose.yml` / `.env` / `docs/**` / `apps/api/src/migrations/*.sql` / `apps/api/src/config/database.config.ts` / `deploy/scripts/b-group-verify.sh` / `deploy/nginx/tls/**` | **QA 零改动** | ✅ 红线全部守住（注：`docs/技术文档_增量V2.1.md` 13:01、`docs/产品需求_增量V2.0.md` 13:18 的 mtime 变动系**其他成员并发编辑**，非本次验证动作；`b-group-verify.sh` 13:06 为工程师 D-1 修复版本） |
| `%TEMP%/tmp.*` 留档目录 | 未清理 | ✅ 有意保留 |

QA harness（shim + compose 修正副本）**全部位于 `%TEMP%\kgbg\`**，仓库内无副本。

---

## 9. 自动化断言脚本实测输出

`python tests/verify_bgroup_execution.py` → **EXITCODE=1，合计 32 条断言：PASS=18 / FAIL=8 / SKIP=6**

```
[A] 环境与前置
  [PASS] Docker 引擎可用
  [PASS] mysql-master 容器存在
[B] DDL 断言
  [FAIL] 关键表全部存在 —— 缺失=['tpl_template','tpl_template_migration_snapshot','tpl_change_log',
                              'tpl_attachment','tpl_favorite','tpl_private_access_grant']
  [PASS] 唯一索引 call_session.uk_dedup —— count=1
  [PASS] 唯一索引 call_session.uk_token —— count=1
  [PASS] 唯一索引 performance_result.uk_current —— count=1          ← 修正 COUNT(DISTINCT) 后转 PASS
  [PASS] 唯一索引 performance_result.uk_month_sales_version —— count=1 ← 同上
  [FAIL] 唯一索引 tpl_template.uk_sys_default_per_type —— count=0
  [PASS] 列 call_session.dedup_key / performance_result.completion_rate / performance_result.is_current
  [FAIL] 列 tpl_template.scope / is_system_default / owner_id / partition —— count=0
  [PASS] 物理外键数量=0 —— count=0
  [PASS] BASE TABLE 数量 >= 20 —— total=24
[C] SHA2 迁移一致性
  [FAIL] 快照行数=3 —— ERROR 1146 (42S02): Table 'keimai.tpl_template_migration_snapshot' doesn't exist
[D] 回滚与幂等
  [FAIL] 回滚存储过程存在
  [SKIP] 回滚前后基线 diff 为空 / sys_operation_log 留痕 / 重跑后不一致行数=0 / 重跑后快照行数=3
         —— 回滚存储过程不存在
[E] 复制与哨兵
  [PASS] mysql-replica-1 read_only=ON —— read_only=1
  [SKIP] mysql-replica-1 复制线程运行 —— SHOW REPLICA STATUS 为空集（复制链路未建立）
  [PASS] mysql-replica-2 read_only=ON —— read_only=1
  [SKIP] mysql-replica-2 复制线程运行 —— 同上
  [PASS] redis-sentinel-1/2/3 哨兵认主 —— addr=172.18.0.9
[F] 宿主 MySQL 9.4 隔离核对（只读）
  [PASS] 宿主无新增 keimai 库 —— 未发现 keimai 目录（宿主未被污染）
  [PASS] 宿主 11 个业务库仍在 —— 11/11 完好
```

**可复用性**：脚本仅用标准库（`subprocess`/`pathlib`/`re`/`json`），可重复运行（幂等），支持 `--compose` 指定其他 compose 文件、`--json` 输出机器可读结果。工程师修复后**原样重跑即可回归**，无需任何改动。

---

## 10. Known Issues 清单（按性质分类）

### A. 必须由工程师 / 架构师修（阻塞 M1）

| ID | 问题 | 位置 | 建议修法（均已实证） |
|---|---|---|---|
| D-A | 只读父挂载下嵌套 bind → 容器无法创建 | `docker-compose.yml:67-68` | 扁平化嵌套（migrations 挂到 `/docker-entrypoint-initdb.d-migrations`）+ 同步改入口 10 条 SOURCE 路径；或父挂载改 `:rw` |
| D-B | mysqld 因未知变量 Abort | `docker-compose.yml:61` | 改 `--plugin-load-add=semisync_master.so`；半同步在插件加载后用 `SET GLOBAL rpl_semi_sync_master_enabled=1` 启用（设计要求半同步，见 `docs/技术文档_增量V2.1.md:2296`、`docs/项目任务排期.md:45`） |
| D-C | initdb.d 缺 V1.0 基线 → SOURCE#2 必失败 | `deploy/mysql/init/01_keimai_migrations.sql:13-22` + `deploy/README.md:50` | 架构师拍板：(a) 补可执行基线脚本作为 SOURCE#0，或 (b) 修正 README 口径 + 脚本先落基线 |
| D-D | mysql 客户端遇错即中止整批 SOURCE | 同上 | 与 D-C 同解；另建议入口加 `SOURCE` 前的存在性/前置断言，避免静默半迁移 |
| D-E | Redis 7.2 Sentinel 拒绝主机名 monitor | `docker-compose.yml:160,179,198` | printf 模板追加 `sentinel resolve-hostnames yes` |
| D-F | 主故障转移 90s 内不产生新主 | `docker-compose.yml:129,142,160` + `b-group-verify.sh:558` | 脚本改用 `docker pause` 注入主故障（实测 33s）；或 compose 固定 redis-master IP |
| D-G | 唯一索引断言用 `COUNT(*)`，多列唯一索引必误判 | `b-group-verify.sh:354-362` | 改 `COUNT(DISTINCT index_name)` 且要求 `non_unique=0`（本轮 `tests/verify_bgroup_execution.py` 已按此实现并实测由 FAIL 转 PASS） |
| D-H | `b-group-verify.sh` 的 `rollback` 项缺「先手工应用 rollback 脚本」步骤 | `b-group-verify.sh:444-446` | README 已声明 rollback 脚本不参与正向执行、仅在演练时手工调用；脚本应先 `db_source` 该脚本再建过程，否则永远判 FAIL |

### B. 环境限制（BLOCKED，**不路由 Engineer**）

| ID | 问题 | 结论 |
|---|---|---|
| E-1 | 本机无 GitLab Runner | `ci` 项 BLOCKED（EXITCODE=2）——**正确的如实判定** |
| E-2 | MinIO 镜像（`minio/minio`、`minio/mc`）两个代理源均拉取失败 | B 组 6 项**均不依赖 MinIO**，本轮未受影响；若后续项依赖则按「镜像缺失」登记 BLOCKED |
| E-3 | MySQL 主从复制链路未建立（`SHOW REPLICA STATUS` 空集） | `deploy/README.md:44` **已声明**由运维初始化脚本补齐 → 文档已声明的编排缺口，归 Known Issues / BLOCKED，**不判源码缺陷**。补充风险：从库未挂 initdb.d，即便链路建立也无 schema，追平方案需架构师明确 |

### C. 已登记可接受（无需动作）

| ID | 说明 |
|---|---|
| C-1 | `kg_bgroup_verify` 的 43 个 `%TEMP%/tmp.*` 留档目录 —— 脚本有意保留证据的设计，不清理、不判缺陷 |
| C-2 | `deploy/mysql/init/migrations/` 空目录 —— QA 绕行产物（见 §8），待主理人决定去留 |
| C-3 | `sha2`/`ddl` 项在缺表时会把 mysql 错误文本回显到 stdout（`expected=3 actual=` 可读性差）—— 不影响判定，仅建议脚本后续改为把错误写入 LAST_NOTE |
| C-4 | Redis 7.2 哨兵 `role-reported` 字段在 INFO 探活失败时显示为 `master` 而非 `slave` —— Redis 自身行为，非本仓缺陷 |

---

## 11. M1 / T-04 最终裁决

### ① B 组 6 项现在的判定

| 项 | 判定 | 决定性依据 |
|---|---|---|
| `migration` | **FAIL** | D-A / D-B 使 mysql-master 无法启动（as-committed）；即便绕开，D-C 使 initdb.d 在 SOURCE#2 中止，仅建出 24/32 表 |
| `ddl` | **FAIL** | `tpl_template` 等 6 张关键表缺失；`uk_sys_default_per_type` 不存在 |
| `sha2` | **FAIL** | `tpl_template_migration_snapshot` 不存在，无法做任何 SHA2 逐字比对 |
| `replication` | **FAIL（脚本判定）/ BLOCKED（QA 裁决）** | MySQL 侧：空集 = 文档已声明的编排缺口（不路由）；Redis 侧：D-E 使哨兵起不来、D-F 使故障转移 90s 内不产生新主（**路由**） |
| `rollback` | **FAIL** | `km_rollback_v1_templates` 过程不存在（D-H：脚本缺手工应用 rollback 脚本的步骤）；且 `tpl_template` 缺失使演练无对象 |
| `ci` | **BLOCKED** | 8 个 stage 全部通过；pipeline 绿灯需 GitLab Runner（E-1） |

**PASS=0 / FAIL=4 / BLOCKED=2。**

### ② M1 能否宣告通过？能否放行 T-04？

> ## **M1：❌ 不能宣告通过。**
> ## **T-04：❌ 不能放行。**

**确切依据（均为本轮实测，非套用上轮结论）：**

1. **可启动性层**：as-committed 的 `docker-compose.yml` **无法启动 mysql-master**（D-A 容器无法创建 → D-B mysqld Abort → 240s 健康超时，EXITCODE=1）。整个自建拓扑（含 api/ws/scheduler/nginx）在这两处修复前**不可用**，这是 M1「真实环境可用」这一验收口径的硬性反证。
2. **迁移完整性层**：D-C + D-D 使 initdb.d 在空卷场景**必然中途失败**，只建出 24/32 表，`tpl_template` 等核心表缺失 → B 组 DDL / SHA2 / 回滚三项**全部无法取证**，不是「取证后不合格」，而是「根本取不到证」。
3. **高可用层**：D-E 使 3 个 Redis 哨兵全部崩溃重启；D-F 使主故障转移 90s 内不产生新主（实测 135~149s 仍未切换，日志 `-failover-abort-no-good-slave`）。设计要求「Redis 7 Sentinel（1 主 2 从 + 3 哨兵）」「MySQL 8 主从半同步」（`docs/项目任务排期.md:45`）**均未达成**。
4. **验收工具自身层**：D-G 使 `ddl` 项在 schema 完全正确时仍会误判 FAIL；D-H 使 `rollback` 项永远无法通过。**验收脚本不具备判「PASS」的能力**，即使被测系统修好也无法给出绿灯。
5. **D-3 澄清**：本轮最重要的未知项**已结案且为阴性** —— `SOURCE` 机制在 MySQL 8.0.46 initdb.d 批处理模式下**可用且已实证生效**，**无需**按 `.sh` 备选方案重做。请勿再为此方向投入。

**放行 T-04 的最小前置条件（建议派单顺序）**：
1. 工程师修 D-A、D-B、D-E、D-F（均为 `docker-compose.yml` 内改动，有本报告的已验证修法）；
2. 架构师就 D-C/D-H 拍板基线归属口径（补可执行 V1.0 基线 vs 修正 README + 脚本先落基线）；
3. 工程师修 D-G、D-H（验收脚本断言方法与步骤）；
4. QA 复跑 `KG_BGROUP_PURGE=1 bash deploy/scripts/b-group-verify.sh all` 并重跑 `tests/verify_bgroup_execution.py`，要求 **EXITCODE=0** 且断言 **FAIL=0**；
5. 另行处理 E-3（MySQL 从库初始化/追平方案）与 E-1（CI 绿灯闭环）—— 前者需架构师方案，后者需 Runner。

---

## 12. 智能路由判定

```
ROUTE: Engineer
```

**理由**：本轮判定失败的 4 项（`migration`/`ddl`/`sha2`/`rollback`）与 `replication` 的 Redis 侧，全部指向**仓库内的源码/配置/脚本缺陷**（D-A、D-B、D-C、D-D、D-E、D-F、D-G、D-H），有明确的文件 + 行号 + 实测值 + 已验证修法，**无一属于环境限制**。

**不路由 Engineer 的项**（已单列为 BLOCKED / Known Issues）：E-1 无 GitLab Runner、E-2 MinIO 镜像缺失、E-3 MySQL 复制编排缺口（`deploy/README.md:44` 已声明）。

**未使用 `ROUTE: QA`**：本轮唯一由 QA 自身引入的问题（唯一索引断言 `COUNT(*)` → `COUNT(DISTINCT index_name)`）已在 `tests/verify_bgroup_execution.py` 内**自修并重跑通过**（`uk_current` / `uk_month_sales_version` 由 FAIL 转 PASS），未产生需回退给工程师的失败断言。

---

## 13. 复现步骤（供工程师回归）

```bash
# 0) 确认引擎就绪、无容器
docker version --format '{{.Server.Version}}|{{.Server.Os}}'
docker ps -a --format '{{.Names}}'; docker volume ls -q

# 1) 修完 D-A/D-B 后，清卷重跑（唯一带 PURGE 的项）
KG_BGROUP_PURGE=1 bash deploy/scripts/b-group-verify.sh migration

# 2) 其余 5 项一律不带 KG_BGROUP_PURGE
bash deploy/scripts/b-group-verify.sh ddl
bash deploy/scripts/b-group-verify.sh sha2
bash deploy/scripts/b-group-verify.sh replication
bash deploy/scripts/b-group-verify.sh rollback
bash deploy/scripts/b-group-verify.sh ci

# 3) 一次性回归
bash deploy/scripts/b-group-verify.sh all        # 要求 EXITCODE=0
python tests/verify_bgroup_execution.py           # 要求 EXITCODE=0，FAIL=0
```

**注意**：`replication` 项若改用 `docker pause` 注入主故障，`docker compose stop` 造成的 DNS 别名移除将不再发生（实测 33s 完成切换）。

---

# 第三轮 · §16 收口轮（V2.1.3 落地后 · 容器复跑 + Q12~Q15 取证）

> 执行人：Edward（software-qa-engineer-2，V 面验收资产唯一写者，§16.6.6 F1/F2）
> 日期：2026-11-16　判定标准：`docs/技术文档_增量V2.1.md` §16.4 / §16.4.7 / §16.4.8

## R1. 冻结清单核对（`tests/workspace_freeze_manifest.txt`）

| 项 | 结果 |
|---|---|
| 17 个文件的 SHA256 逐项比对 | **全部一致**（0 处不一致） |
| 含 §16 关键文件：`docker-compose.yml` / `.env` / `.env.example` / `database.config.ts` / `00_v1_baseline.sql` / `01_keimai_migrations.sql` / `replica-init.sh` / `init-replica/README.md` / `b-group-verify.sh` / `deploy/README.md` / `docs/ddl/V2.1_increment.sql` | ✅ 一致 |
| 5 个源码树聚合哈希 | 算法未复现（清单未给出聚合算法定义）→ 仅记录，不作判定依据 |

**结论：清单有效、工作区与冻结基线一致，可用于本轮复跑。**

## R2. `tests/verify_m1.py`（F3③ 前置）

**落地事实**：派工单假定「4 条 FAIL 尚未处置」，但**实测该处置已在文件中**（`uk_type_scope()` 收窄作用域、C8.7 = A2′、C8.8 = B1′、`bash_exec_available()` 判 WSL 启动器并显式记 SKIP）。故本轮**未重复实现**，只做了一处**加强**：

| 断言 | 改前 | 改后 | 依据 |
|---|---|---|---|
| **C8.7（A2′）** | 只校验「基线含 `UNIQUE KEY uk_type (type)`」+「入口含 `index_name='uk_type'`」+「目录外零出现」 | **追加第②条的后半段**：入口必须把该计数与 **0** 比较（`@\w+ = 0` 或 `uk_type=0`），否则无法证明旧唯一索引已被废止 | §16.6.4 A2′ 原文「入口必须含对 `index_name='uk_type'` 的存在性校验**且期望计数 = 0**」 |

**另处置一处并发引入的冲突断言**：`C2.11`（A3′「DDL 执行顺序总表含基线行且格式受控（序 0 行）」）在架构师**删除「序 0」基线行**后必然 FAIL（该断言要求总表恰 12 行含序 0 行）。按主理人派工「若你此前断言过『存在序 0 基线行』或『总表 12 行』，改为『基线信息在 :15 注释与 `00_v1_baseline.sql` 文件本体』」改写为：总表**恰 11 行（序 1..11）**且与 `MIGRATION_FILES` 一致 + **无序 0 行** + `:15` 注释指向 `00_v1_baseline.sql` 并声明基线不进正向链 + 基线文件本体含 7 张 V1.0 基线表。

**实跑**：`python tests/verify_m1.py --no-report` → **TOTAL=104 PASS=102 FAIL=0 SKIP=2，EXITCODE=0**
- C13.1 / C13.2 = **SKIP**（非 FAIL）：Windows CreateProcess 优先选中 `C:/Windows/System32/bash.exe`（WSL 启动器）撞 Program Blacklist → 按 §16.6.4 C1 记 SKIP 并写明原因。**附证**：Git Bash 直跑 `bash -n deploy/scripts/b-group-verify.sh` / `bash -n deploy/mysql/init-replica/replica-init.sh` **均 EXIT 0**，脚本本身无语法错误。
- **C2 = PASS=10 FAIL=0**：架构师删除 `docs/ddl/V2.1_increment.sql`「序 0」基线行**未破坏** C2.9 / C2.10（我的断言本就未依赖「序 0 行存在」）。

## R3. F3 基线快照（7 条命令真实 EXITCODE）

| 命令 | EXITCODE |
|---|:-:|
| `docker compose --env-file .env -f docker-compose.yml config --quiet` | **0** |
| `bash -n deploy/scripts/b-group-verify.sh` | **0** |
| `bash -n deploy/mysql/init-replica/replica-init.sh` | **0** |
| `pnpm typecheck` | **0** |
| `pnpm build` | **0** |
| `pnpm exec prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"` | **0** |
| `pnpm exec eslint .` | **0** |
| `python tests/verify_m1.py --no-report` | **0**（101/101，2 SKIP） |

## R4. B 组 6 项容器复跑（逐项真实 EXITCODE + 耗时）

| 项 | EXITCODE | 耗时 | 判定 | 依据 |
|---|:-:|---:|:-:|---|
| `migration` | **1** | 58s | **FAIL（验收脚本假判 D-L）** | 容器日志 `KM_MIGRATE_OK` + 37 表 + 台账 11 全部正确；脚本因表名提取误把基线注释里的 `CREATE TABLE IF NOT EXISTS` 解析成表名 `if` 而判 FAIL |
| `ddl` | **0** | 14s | ✅ **PASS** | 37 表齐备 / 唯一索引 / 零外键 / 台账 11 行 |
| `sha2` | **0** | 5s | ✅ **PASS** | 快照 3 / SHA2 逐字一致 / 三类各 1 条公共默认行 |
| `replication` | **1** | 37s | **FAIL（脚本假判 D-J + 真实缺陷 D-I/D-N）** | 脚本查不存在的 `information_schema.global_variables` → 半同步假 FAIL（实测变量确为 ON）；真实侧复制链路未建立 |
| `rollback` | **0** | 10s | ✅ **PASS** | 过程存在 / 回滚后逐字不变 / 留痕 / 重跑不一致=0 / 快照仍=3 |
| `ci` | **2** | 47s | ⛔ **BLOCKED** | 8 个 stage 全通过；本机无 GitLab Runner（正确的如实判定） |

**独立门禁**：`python tests/verify_bgroup_execution.py` → **131 条断言：PASS=115 / FAIL=11 / WARN=1 / SKIP=4，EXITCODE=1**
（断言总数由 111 增至 131：新增 Q13g / Q15 / 顶层 `.sql` 集合等）

## R5. Q12 ~ Q15 取证结果

### Q12 · 重跑入口 = 预期拒绝 + 状态零变化（§16.4.5）
| 判据 | 实测 |
|---|---|
| 重跑**入口脚本** `01_keimai_migrations.sql` 非零退出 | exit=**1** ✅ |
| 日志含 `KM_MIGRATE_ABORT`（**前缀**判据，不匹配措辞） | ✅ 命中 |
| 分支归因 | **B4**（台账存在 + FORWARD DONE>0 → 拒绝重复执行）✅ |
| BASE TABLE 仍 = 37 | before=37 → after=37 ✅ |
| 台账 DONE 仍 = 11 / 快照仍 = 3 / `sys_config` 全局仍 = 31 | ✅ 三项全零变化 |
| ROUTINES `km_migrate_preflight` = 1（**预期残留**：客户端遇错即止 ⇒ DROP 未执行） | ✅ WARN（不计失败） |
| ROUTINES `km_rollback_v1_templates` = 0（正向链未引入） | 实际 1（**已由回滚演练手工应用**，属预期残留）→ WARN（不计失败） |

> ★ **作用范围限定已实现**：Q12 只作用于入口脚本；基线脚本 `00_v1_baseline.sql` **幂等**（`CREATE TABLE IF NOT EXISTS` / `INSERT … WHERE NOT EXISTS` / 台账 `ON DUPLICATE KEY UPDATE exec_no=exec_no+1`），其两处 `KM_MIGRATE_ABORT` 是**基线自检**而非「重跑即拒绝」→ 对它重跑**应当成功**，绝不泛化拒绝。

### Q13 · 从库组（§16.4.6）
| 断言 | 实测 | 判定 |
|---|---|:-:|
| Q13a `SHOW REPLICA STATUS` 非空 + IO/SQL Running + 延迟 ≤ 1 | IO=**No**/Connecting、SQL=No、behind=NULL | ❌ |
| Q13b 从库 37 表齐备 | **0 表** | ❌ |
| Q13c 从库台账 DONE=11 | 表不存在 | ❌ |
| Q13d 从库 `sys_config` 31 / `tpl_template` 3 | 表不存在 | ❌ |
| Q13e ★ 从库日志**不得**出现 `running /docker-entrypoint-initdb.d/` | 无该行 | ✅ |
| Q13f 复制账号 `keimai_repl` 存在且具 `REPLICATION SLAVE` 权限 | 存在 | ✅ |
| 从库 `read_only=ON` | 1 / 1 | ✅ |

### Q13g · 半同步真生效（防静默降级，§16.4.6 新增）
| 变量 | 实测 | 判定 |
|---|---|:-:|
| 主库 `Rpl_semi_sync_master_status` | **OFF** | ❌ FAIL |
| 主库 `Rpl_semi_sync_master_clients` | **0**（零个半同步副本注册） | ❌ FAIL |
| 主库 `Rpl_semi_sync_master_no_tx` | **>0（实测 4~33 递增）** | ❌ FAIL |
| 从库 `Rpl_semi_sync_slave_status` | ON / ON | ✅ |

**归因（按主理人裁决的两个时间戳口径）**：
- ① 半同步启用时刻 = health log 中首个 `ExitCode=0` 探针的 `Start`（healthcheck 首次 `SET GLOBAL` 成功）
- ② 复制链建立时刻 = **以从库 IO 线程实态为准**（`Replica_IO_Running=Yes`）；`replica-init` 日志里的 `START REPLICA` 只表示**命令已下发**，不代表建链成功

→ 本轮 **② 从未发生**（IO 线程从未 Running）⇒ 「半同步 ON ~ 副本注册」窗口**从未闭合** = [①, ∞) ⇒ `no_tx>0` **落在窗口内** ⇒ **真实缺陷，ROUTE: Engineer**（半同步开着却零副本注册 ⇒ 每一笔写都静默降级为异步）。

### Q14 · fail-closed 反向取证 S0~S7（§16.4.7）
| 步 | 期望 | 实测 | 判定 |
|:-:|---|---|:-:|
| S0 | 清卷重建至 healthy | healthy（25s） | ✅ |
| S0b | **阶段感知等待**：`start_period 300s` + `retries 12 × interval 10s = 120s` | 已覆盖 | ✅ |
| S1 | 基线态记录 | api/ws 未启动（**注**：本地无 `keimai/api:2.1.0` 镜像 ⇒ 本项为弱证据） | ⚠️ WARN |
| S2 | 制造半迁移 `DROP TABLE keimai.tpl_template_migration_snapshot` | 已执行（一次性卷） | — |
| S3 | 等 ≥2 个 healthcheck 周期 | 实测需等满 120s 失败窗口 | ✅（脚本已修正） |
| **S4** | **主库必须 `unhealthy`** | **unhealthy** ✅；health log `ExitCode=1` + `KM_HEALTH: KM_MIGRATE_INCOMPLETE missing tables: tpl_template_migration_snapshot (expected 36 business tables + km_schema_migration ledger)` | ✅ |
| S5 | api/ws/scheduler 未运行 | 均未运行（弱证据，同 S1） | ✅ |
| **S6** | **health log 失败原因可定位** | ✅ `KM_MIGRATE_INCOMPLETE` + `missing tables:` / `ledger_done=` | ✅ |
| S7 | `down -v` 恢复 | 已恢复 | ✅ |

**★ 关键正面结论：C6/C7 fail-closed 确实生效。** 且我**直接验证了 healthcheck 的退出码语义**：在容器内直跑该命令 → 缺表时 **exit 1** + 可定位诊断；半同步段失败只打 `KM_HEALTH: WARN … degraded to ping`、**不参与 unhealthy 判定**（best-effort 语义正确）。

### Q15 · initdb.d 执行链运行时取证 S0~S6（§16.4.8）
| 步 | 期望 | 实测 | 判定 |
|:-:|---|---|:-:|
| S1 | `KM_MIGRATE_OK` ≥ 1 | **1** | ✅ |
| **S2** | **`[KM_MIGRATE_CHECK]` 恰 11 条** | **11** | ✅ |
| S3 | 台账 DONE = 11（10 forward + 1 基线 phase=BASELINE） | 11 / BASELINE=1 | ✅ |
| S4（B4） | FORWARD DONE>0 时重跑入口被拒 + 状态零变化 | exit=1、abort=True、37→37 | ✅ |
| S5（B6） | `DROP TABLE keimai.sys_user` → 重跑入口被拒 | exit=1、abort=True | ✅ |
| S6 | `down -v` 恢复 | 已恢复 | ✅ |

> **S2 = 11 是 D-D「静默半迁移」的直接反证**：不等于 11 就说明有 forward 产物断言被跳过。本轮**恰好 11** ⇒ 10 条 forward 的产物断言**全部执行**，无跳过。

## R6. 「静默半迁移」机制事实与两态可观测差异（§16.3.4）

> **机制（缺了它下次同样现象还会被误判）**：
> initdb.d 执行失败 → entrypoint 中止 → `restart: unless-stopped` 重启容器 → **此时数据卷已非空** → entrypoint **跳过 initdb.d** → mysqld 正常启动 → **容器变 healthy 但 schema 残缺**。

| 可观测维度 | 半迁移 + 无 fail-closed（历史病灶） | 半迁移 + §16.3.4 fail-closed（本轮） |
|---|---|---|
| 容器健康状态 | **healthy**（看起来是好的，更危险） | **unhealthy** |
| health log | 无任何迁移完整性诊断 | `KM_HEALTH: KM_MIGRATE_INCOMPLETE missing tables: …` / `ledger_done=… not_done=…` |
| api / ws / scheduler | **会启动**（可能被连到残缺 schema） | **不启动**（`depends_on: service_healthy` 阻断） |
| 库内表数 | 24（只到 `V2.1__create_increment_tables.sql` 那一步） | 37 减去被破坏的表 |
| 判定时机 | 无法判定 | start_period(300s) 过后连续失败 12×10s 才判 unhealthy ⇒ **取证必须等满该窗口** |

## R7. 14 项最终状态表

| # | 验收项 | 状态 | 实测依据 |
|:-:|---|:-:|---|
| 1 | 冻结清单核对 | ✅ | 17 文件 SHA256 全一致 |
| 2 | `verify_m1.py` 归零 | ✅ | TOTAL=104 PASS=102 **FAIL=0** SKIP=2 |
| 3 | F3 基线快照（7 条） | ✅ | 全部 EXITCODE=0 |
| 4 | `migration`（脚本） | ❌ FAIL | **D-L 假判**（实现侧正确：`KM_MIGRATE_OK` + 37 表 + 台账 11） |
| 5 | `ddl` | ✅ PASS | EXITCODE=0 |
| 6 | `sha2` | ✅ PASS | EXITCODE=0 |
| 7 | `replication`（脚本） | ❌ FAIL | **D-J 假判** + 真实 D-I/D-N |
| 8 | `rollback` | ✅ PASS | EXITCODE=0 |
| 9 | `ci` | ⛔ BLOCKED | 无 GitLab Runner（环境限制） |
| 10 | Q12 | ✅ | B4 拒绝 + 四项零变化 + ROUTINES 残留 |
| 11 | Q13 | ❌ | Q13e/Q13f ✅；Q13a~Q13d 因复制链路未建立 |
| 12 | Q13g | ❌ | status=OFF、clients=0、no_tx>0（**静默降级，真实缺陷**） |
| 13 | Q14 fail-closed | ✅ | S4=unhealthy + S6 诊断可定位 + S7 恢复 |
| 14 | Q15 执行链 | ✅ | S1/S2(11)/S3/S4/S5/S6 全过 |
| — | 独立门禁总计 | — | **131 条：PASS=115 / FAIL=11 / WARN=1 / SKIP=4** |

## R8. 待修缺陷清单

### A. 真实实现缺陷（ROUTE: Engineer）
| ID | 缺陷 | 位置 | 实测证据 | 建议修法 |
|---|---|---|---|---|
| **D-I** | 复制账号落 `caching_sha2_password`，`CHANGE MASTER TO` 未取 RSA 公钥 → IO 线程认证失败 | `deploy/mysql/init-replica/replica-init.sh:102` + `CHANGE MASTER TO` | `Last_IO_Error: … Authentication plugin 'caching_sha2_password' reported error: Authentication requires secure connection.`；`Get_Source_Public_Key: 0` | `CHANGE MASTER TO … GET_SOURCE_PUBLIC_KEY=1`（推荐）/ `IDENTIFIED WITH mysql_native_password` / 复制通道启用 TLS |
| **D-N** | ★ 从库 entrypoint 本地创建的 `keimai`@`%` 用户与主库 binlog 中的 `CREATE USER` 冲突 → **ERROR 1396** → 从库 SQL 线程中止 → 从库永远拿不到 schema | 冲突点：官方镜像 entrypoint 的 `CREATE USER IF NOT EXISTS` vs 主库 binlog 的 `CREATE USER`（无 IF NOT EXISTS） | 从库日志：`Error 'Operation CREATE USER failed for 'keimai'@'%'' … Query: 'CREATE USER 'keimai'@'%' IDENTIFIED WITH 'caching_sha2_password' …' Error_code: MY-001396`；两台从库表数均为 **0** | 二选一：① 从库**不**设 `MYSQL_USER`/`MYSQL_PASSWORD`（或由 `mysql-replica-init` 在建链前 `DROP USER 'keimai'@'%'`）；② 主库侧该 CREATE USER 用 `sql_log_bin=0` 不入 binlog |

### B. 验收脚本假判（V 面 = 我的资产，本轮按 F4 只报告未改）
| ID | 缺陷 | 位置 | 实测 | 修法 |
|---|---|---|---|---|
| **D-L** | 表名提取未剥离 SQL 注释 → 基线第 62 行注释里的 `CREATE TABLE IF NOT EXISTS` 被正则**回溯**成表名 `if` | `deploy/scripts/b-group-verify.sh:345-347` | `migration` 项 FAIL：「迁移声明但库中缺失的表: if」 | 先 `sed 's/--.*$//'` 再 grep（已验证：剥离后提取 **37** 张，与库内双向零差集） |
| **D-J** | 半同步断言查 `information_schema.global_variables` —— **该表 MySQL 8.0 不存在**（`ERROR 1109`） | `b-group-verify.sh:692,694` | `replication` 项 FAIL：「半同步开关未开启（未加载）」，而实测 `rpl_semi_sync_master_enabled=ON`、插件 ACTIVE | 换 `performance_schema.global_variables` |
| **D-K** | replica-init 退出码读**运行中**容器的 `.State.ExitCode`（恒 0）→ 假 PASS，且掩盖真实故障 | `b-group-verify.sh:671-683` | 脚本打印「执行成功（exit 0）」而容器仍 `Up`、链路仍 `Connecting` | `docker wait` 后再读退出码；并断言从库 `Replica_IO_Running=Yes` |

### C. 环境限制（BLOCKED，不路由 Engineer）
| ID | 说明 |
|---|---|
| E-1 | 本机无 GitLab Runner → `ci` 项恒为 EXITCODE=2（`all` 汇总需豁免说明） |
| E-2 | 本地无 `keimai/api:2.1.0` 镜像 ⇒ **api/ws/scheduler 无论如何都不会启动** ⇒ Q14 的 S1/S5「api/ws 未运行」是**弱证据**（不能据此断定 `depends_on: service_healthy` 的阻断逻辑生效，只能证明「未启动」） |
| E-3 | `C:/Windows/System32/bash.exe`（WSL 启动器）在 Program Blacklist ⇒ `verify_m1.py` 的 C13.1/C13.2 判 SKIP（已附 Git Bash 直跑 EXIT 0 佐证） |

## R9. 智能路由判定

> ## **`ROUTE: Engineer`**
> **D-I（复制认证）+ D-N（CREATE USER 冲突）** 是真实的实现缺陷，各有决定性运行时证据（IO 线程 `Authentication requires secure connection`；从库 worker `MY-001396` + 从库 0 表 + 主库半同步 `clients=0`/`status=OFF`/`no_tx>0`）。二者共同导致 §16.2 的从库裁决**未闭环**。
> D-L/D-J/D-K 三处**验收脚本假判**属 V 面资产（§16.6.6 F1/F2 归我写），但按 F4「复跑期间全队只读」本轮**只报告不修改**；待复跑结束后由我单点修复（不会出现与工程师并行写同一文件）。
> 环境类限制（E-1/E-2/E-3）一律 **BLOCKED，不路由 Engineer**。

## R10. M1 / T-04 裁决（第三轮）

> ## **M1：❌ 不能宣告通过。**
> ## **T-04：❌ 不能放行。**

**依据（本轮实测）**：

**已达成（较上一轮的实质进展）**：
- ✅ 迁移编排侧全部闭环：`00_v1_baseline.sql` 落地 → 入口输出 `KM_MIGRATE_OK`；**`[KM_MIGRATE_CHECK]` 恰 11 条**（D-D 静默半迁移的直接反证通过）；台账 11 行 DONE（1 基线 + 10 forward）；**Q12 重跑被干净拒绝且四项状态零变化**（B4）；**Q15 S5（B6 分支）也正确拒绝**
- ✅ **C6/C7 fail-closed 实证生效**（Q14 S4=unhealthy + S6 诊断可定位 + S7 恢复），并直接验证了 healthcheck 的退出码语义（缺表 → exit 1；半同步段 best-effort 不参与判定）
- ✅ `ddl` / `sha2` / `rollback` 三项 **EXITCODE=0**；`ci` 8 stage 全通过
- ✅ §16.4 断言口径全部落地并被我的独立门禁覆盖（131 条断言）

**未达成（仍阻塞）**：
- ❌ **D-I + D-N → 复制链路无法建立**：两台从库 **0 张表**、SQL 线程中止（`MY-001396`）、IO 线程认证失败
- ❌ **Q13g 静默降级**：主库 `Rpl_semi_sync_master_status=OFF`、`clients=0`、`no_tx>0` ⇒ **半同步开着却零副本注册，每一笔写都静默降级为异步** —— 这是设计要求被静默降级、数据丢失风险回归，从外部只看「复制没起来」是看不出来的
- ❌ **验收脚本仍有 3 处假判**（D-L/D-J/D-K）⇒ `migration` 与 `replication` 两项在实现正确时仍会判 FAIL；且 D-K 的假 PASS 会**掩盖** D-I 这类真实故障

**放行 T-04 的最小剩余前置**：
1. 工程师修 **D-I**（复制认证）与 **D-N**（从库本地用户与 binlog CREATE USER 冲突）→ 复制链路建立、半同步 `clients≥1`/`status=ON`/`no_tx` 归零
2. 我修 **D-L / D-J / D-K**（V 面验收脚本 3 处假判）
3. QA 复跑：`b-group-verify.sh all`（`ci` 因 E-1 需豁免说明）要求 **6 项中 5 项 EXITCODE=0**；`verify_bgroup_execution.py` 要求 **FAIL=0**
4. 另需环境侧补 `keimai/api:2.1.0` 镜像（E-2），否则 Q14 的 api/ws 阻断逻辑无法做正面取证

---

## 第四轮 · V 面三缺陷 + 索引笔误修复后的收口复跑（任务 #43）

### V1. 改动清单（精确行号）

| # | 文件 | 行号 | 改前 | 改后 | 依据 |
|:-:|---|---|---|---|---|
| 1 | `deploy/scripts/b-group-verify.sh` | ~345-350 | `grep -hoiE 'CREATE TABLE…'` 直扫源文件 | `cat … \| sed 's/--.*$//' \| grep -oiE …` 先剥 SQL 行注释 | D-L；基线第 62 行注释里的 `CREATE TABLE IF NOT EXISTS` 被正则回溯成表名 `if` |
| 2 | 同上 | ~701-702 | `docker inspect -f '{{.State.ExitCode}}'` | `docker wait "${init_cid}"` 取真实退出码 | D-K；运行中容器 `.State.ExitCode` 恒 0，假 PASS 会掩盖建链失败 |
| 3 | 同上 | ~721 / ~723 | `FROM information_schema.global_variables` | `FROM performance_schema.global_variables` | D-J；MySQL 8.0 无该表（`ERROR 1109`） |
| 4 | 同上 | ~726-745 | 仅判 IO/SQL Running | 显式摘出 `Replica_IO_Running` / `Replica_SQL_Running` / `Last_IO_Error` 三字段并**新增 `Last_IO_Error` 为空的硬判据**；完整 `SHOW REPLICA STATUS\G` 仍留档 | D-K 二段；可观测性 + 区分「链路未建立」与「链路已建立但延迟不收敛」 |
| 5 | `tests/verify_bgroup_execution.py` | 130 | `("tpl_change_log", "idx_transfer_batch")` | `("tpl_template", "idx_transfer_batch")` | engineer-3 核实：`idx_transfer_batch` 实属 `tpl_template`（`V2.1.2__alter_tpl_transfer.sql:36`），`tpl_change_log` 只有 `idx_action` |
| 6 | 同上 | Q2b | `advisory=True`（不计退出码） | **硬判据，缺失即 FAIL** | 主理人明确要求不得降级 WARN |
| 7 | 同上 | Q7 | `tpl_change_log MIGRATE 留痕 = 3` | `>=3 且为 3 的整数倍（每批 3 条）` | **QA 自身口径修正**：回滚演练每次重跑正向迁移 +3，累计值 6/9 是正确的；整除判据保留「每批 3 条」语义（少写/多写一条仍 FAIL） |

**未改**：C2.10 / C2.11 的 **11 行、无序 0** 口径（A 项终裁），文档面改动后 `verify_m1.py` 仍 FAIL=0。
**未越界**：R 面（`replica-init.sh` / `01_keimai_migrations.sql` / `docker-compose.yml`）零改动。

### V2. 三道门禁复跑真实输出

| 门禁 | 结果 |
|---|---|
| `python tests/verify_m1.py --no-report` | **TOTAL=104 PASS=102 FAIL=0 SKIP=2，EXITCODE=0** |
| `python tests/verify_bgroup_execution.py` | **131 条：PASS=125 FAIL=0 WARN=2 SKIP=4，EXITCODE=0** |
| `KG_BGROUP_PURGE=1 bash deploy/scripts/b-group-verify.sh all` | **PASS=5 FAIL=0 BLOCKED=1（仅 ci，无 GitLab Runner），EXITCODE=2，耗时 189s** |

`all` 汇总原文：
```
migration      PASS
ddl            PASS
sha2           PASS
rollback       PASS
replication    PASS
ci             BLOCKED   本机无 GitLab Runner，pipeline 绿灯无法闭环…
合计 6 项：PASS=5 FAIL=0 BLOCKED=1 SKIPPED=0
```

**2 条 WARN 均为预期残留 / 按裁决不判 FAIL**：`km_rollback_v1_templates`=1（回滚演练手工应用）、`Rpl_semi_sync_master_no_tx`=11（累计计数器，按主理人裁决带归因不判 FAIL）。

### V3. 终态取证（复跑后实测）

| 项 | 实测 |
|---|---|
| 半同步 | `Rpl_semi_sync_master_status=ON`、`clients=2`、`no_tx=11`、`yes_tx=8` ⇒ **半同步真正生效**（2 个副本注册） |
| 从库 | 两台 `Replica_IO_Running=Yes` / `Replica_SQL_Running=Yes`，**各 37 张表** |
| Q13g | 硬判据（status/clients/slave_status）全部满足；`no_tx=11` 是副本注册前的历史累计（窗口内产生），按裁决 WARN + 归因 |
| 宿主 MySQL 9.4 | 11 个业务库在位、**无 keimai 库**（纯文件系统只读核对） |

### V4. 路由与裁决

> **本轮 V 面修复已收口：`ROUTE: NoOne`（V 面内无剩余缺陷）。**
> B 组实现侧：5 项 PASS、`ci` BLOCKED（环境限制 E-1）⇒ 若以此快照判定，**M1 可宣告通过、T-04 可在「ci 绿灯需 GitLab Runner」豁免下放行**。
> 保留项：`no_tx=11` 按主理人裁决属「半同步启用早于副本注册」窗口内的累计值，本轮以 WARN 归档；若要求「no_tx 严格为 0」则需 R 面调整半同步启用时机（非 V 面）。

