# 从库初始化与复制链路编排（E-3）

> 规格来源：`docs/技术文档_增量V2.1.md` §16.2（V2.1.3 裁决二）。
> 本目录是「从库 schema 归属与复制链路责任边界」的唯一落地点。

## 1. 职责边界

| 主体 | 负责 | 不负责 |
|---|---|---|
| `mysql-master` | 承载**全部** schema 与数据（initdb.d 执行基线 + 10 条 forward），binlog 是唯一真值来源 | — |
| `mysql-replica-1` / `mysql-replica-2` | **只**回放主库 binlog；本地不建任何表 | 不执行基线、不执行 10 条 SOURCE、不做任何本地 DDL |
| `mysql-replica-init`（本目录脚本） | 建复制账号 → 建复制链路 → 等待追平 → 退出 | **禁止**在任何从库上执行 DDL / DML（红线 R-3） |
| 运维（人工） | 生产环境可接管同一脚本 | 不再依赖「人工记得执行」 |

## 2. 五条红线

| 编号 | 内容 | 落地方式 |
|---|---|---|
| **R-1** | 主库数据卷一旦重建（`down -v`），**两个从库数据卷必须同步重建** | 否则从库持有旧的 GTID 集合与复制断点，复制无法追平 |
| **R-2** | 从库**禁止**挂载 `/docker-entrypoint-initdb.d` | `docker-compose.yml` 固化：两台从库只挂数据卷；QA 断言 Q13e 检查从库日志中**不出现** `running /docker-entrypoint-initdb.d/` |
| **R-3** | `mysql-replica-init` **禁止**在任何从库上执行 DDL / DML | 脚本只做 `CREATE USER` / `GRANT` / `SET GLOBAL` / `CHANGE MASTER TO` / `START REPLICA` 与只读查询 |
| **R-4** | 从库 healthcheck **保持 `mysqladmin ping`**，不得把「复制线程 Running」写进健康判据 | 否则本脚本依赖的 `service_healthy` 会与「复制尚未建立」形成死锁；复制 Running 的判定归本脚本与 QA（Q13a） |
| **R-5** | 复制账号口令**一律经 `MYSQL_PWD` 环境变量**传递，不得进 argv / 日志 | 脚本中含口令的 SQL（`CHANGE MASTER TO`）经 stdin heredoc 送入客户端 |

> 为什么从库**不能**自己跑一遍基线与 10 条 SOURCE：从库本地已建出同名表后，
> 复制线程回放主库 DDL 事件必然报 `ERROR 1050 (42S01): Table already exists`
> → 从库 SQL 线程停止（`Replica_SQL_Running=No`）→ 从库停在「看似可用、实为陈旧」的半状态。
> `read_only=ON` 不能阻止该冲突（复制 applier 持 SUPER）。**这比「无 schema」更危险。**

## 3. 何时需要重跑

| 场景 | 是否需要重跑 `mysql-replica-init` |
|---|---|
| 首次部署（空卷 → 主库 healthy → 两台从库 healthy） | ✅ 需要（一次性） |
| 从库数据卷被误初始化（曾挂过 initdb.d） | ❌ 无解 —— 复制必然中断，唯一处置是 `docker compose down -v` 重建该从库卷 |
| 复制链路被误断开（`STOP REPLICA`） | ✅ 需要（或手工 `START REPLICA`，效果等价） |
| 主库重建（`down -v`） | ✅ 必须，且**两个从库卷同步重建**（R-1） |
| 仅轮换 `REPL_USER` / `REPL_PASSWORD` | ✅ 需要（先在主库 `ALTER USER` 改口令，见 §6） |
| 业务代码发布（schema 不变） | ❌ 不需要 |

脚本是**幂等**的：重复执行安全（`CREATE USER IF NOT EXISTS` 幂等、`CHANGE MASTER TO` 幂等重设、
`START REPLICA` 幂等）。

## 4. 用法

```bash
# ① 主库（等 healthy：健康判据含迁移完整性，见 §16.3.4）
docker compose up -d mysql-master

# ② 两台从库（只挂数据卷，不挂 initdb.d —— 红线 R-2）
docker compose up -d mysql-replica-1 mysql-replica-2

# ③ 一次性建立复制链路（exit 0 即成功）
docker compose up -d mysql-replica-init

# ④ 查看结果
docker compose logs mysql-replica-init
docker compose exec -T mysql-replica-1 mysql -uroot -p"$DB_ROOT_PASSWORD" -e "SHOW REPLICA STATUS\G"
```

> `mysql-replica-init` 的 `depends_on` 是 `mysql-master: service_healthy` +
> `mysql-replica-1/2: service_healthy` —— 只有主库**迁移完整性判据**通过、且两台从库
> 已可探活时才会启动本脚本。

## 5. 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `MASTER_HOST` | `mysql-master` | 主库主机名 |
| `MASTER_PORT` | `3306` | 主库端口 |
| `DB_NAME` | `keimai` | 业务库名（从库追平判据用） |
| `REPL_USER` | `keimai_repl` | 复制账号 |
| `REPL_PASSWORD` | `CHANGE_ME` | 复制账号口令（**生产必须改**） |
| `REPLICA_HOSTS` | `mysql-replica-1 mysql-replica-2` | 空格分隔的从库列表 |
| `WAIT_TIMEOUT_SEC` | `300` | 等待追平的最长时长 |
| `MAX_LAG_SEC` | `1` | 可接受的 `Seconds_Behind_Source` 上限 |
| `MYSQL_ROOT_PASSWORD` | `CHANGE_ME` | 各库 root 口令（复用 compose 既有注入） |

## 6. 排查

脚本失败时（exit 1）会打印：

1. 两台从库的**关键字段摘要**（`Replica_IO_Running` / `Replica_SQL_Running` / `Last_IO_Error` / `Last_SQL_Error`），便于首轮即可区分「链路未建立」与「链路已建立但延迟不收敛」；
2. 两台从库的**完整** `SHOW REPLICA STATUS\G`（含 `Get_Source_public_key` / `Last_IO_Error` / `Last_SQL_Error` 等全部字段）；
3. 主库 `SHOW MASTER STATUS`（binlog 文件与位点）。

| 现象 | 判读 | 处置 |
|---|---|---|
| `Replica_IO_Running: Connecting` + `Last_IO_Error` 指向认证失败 | 复制账号口令与 `REPL_PASSWORD` 不一致（`CREATE USER IF NOT EXISTS` **不会**改已存在账号的口令） | 主库执行 `ALTER USER 'keimai_repl'@'%' IDENTIFIED BY '<新口令>';` 后重跑本脚本 |
| `Replica_IO_Running: No` + `Last_IO_Error` 含 `caching_sha2_password` / `Authentication requires secure connection` | 非 TLS 复制链路未向源端取 RSA 公钥（`GET_MASTER_PUBLIC_KEY` 缺失或为 0） | 确认 `replica-init.sh` 的 `CHANGE MASTER TO` 含 `GET_MASTER_PUBLIC_KEY=1`，`SHOW REPLICA STATUS\G` 中 `Get_Source_public_key=1`，然后重跑本脚本 |
| `Replica_IO_Running: No` + `Last_IO_Error` 为主库不可达 | 主库未就绪 / 网络不通 | 先确认 `mysql-master` healthy |
| `Replica_SQL_Running: No` + `Last_SQL_Error` 含 `1050 Table ... already exists` | **从库曾被本地初始化**（违反 R-2） | 唯一处置：`docker compose down -v` 后按 §4 顺序重建 |
| `Replica_SQL_Running: No` + `Last_SQL_Error` 含 `1236` / GTID 集合不一致 | 主库已重建而从库卷未同步重建（违反 R-1） | 主库 + **两台从库**同步 `down -v` 重建 |
| 脚本提示「未找到半同步插件」 | 从库上 `semisync_slave.so` / `semisync_replica.so` 不可用（`@@plugin_dir` 路径异常） | **不阻断**：复制以异步模式工作。需在半同步落地前修复插件目录；Q13g 会因 `Rpl_semi_sync_master_clients = 0` 而 FAIL |
| 从库已追平但表命中数 < 37 | 从库 schema 不完整（正常情况下不可能发生） | 采集上面的 `SHOW REPLICA STATUS\G` 交研发 |

## 7. 半同步对称启用（§16.2.4）

| 库 | 插件 | 开关 | 启用方式 |
|---|---|---|---|
| 主库 | `semisync_master.so`（**命令行** `--plugin-load-add`） | `rpl_semi_sync_master_enabled=1`、`rpl_semi_sync_master_timeout=3000`（毫秒）、`rpl_semi_sync_master_wait_point='AFTER_SYNC'`（默认，禁止改 `AFTER_COMMIT`） | 主库 healthcheck 内幂等 `SET GLOBAL`（D-B 修法） |
| 从库 | `semisync_slave.so`（旧术语，优先）/ `semisync_replica.so`（兜底） | `rpl_semi_sync_slave_enabled=1` / `rpl_semi_sync_replica_enabled=1` | ★ **运行时自适应**：由 `mysql-replica-init` 探测 → `INSTALL PLUGIN` → `SET GLOBAL` |

> ⚠️ **从库的 `command:` 里不得写 `--plugin-load-add=semisync_slave.so`** —— 插件名一旦有误
> 会让 **mysqld 直接 Abort、从库根本起不来**，比「没开半同步」严重得多。改为运行时自适应，
> 全部在 `mysql-replica-init` 内完成：
> ① 探测 `@@plugin_dir` + `information_schema.plugins` + `SHOW VARIABLES LIKE 'rpl_semi_sync%'`；
> ② 命中 → `INSTALL PLUGIN`（未加载时）→ `SET GLOBAL <plugin>_enabled=1`；
> ③ **未命中 → 显式 WARNING 并继续**（复制以异步模式工作，**不得**让从库起不来）；
> ④ **顺序铁律**：安装与 `SET GLOBAL` 必须在 `CHANGE MASTER TO` + `START REPLICA` **之前**完成 ——
> 这样 I/O 线程首次连接即以半同步身份注册，无需再 `STOP/START REPLICA IO_THREAD`。
>
> ⚠️ `rpl_semi_sync_master_enabled` 是**插件变量**：插件未加载时 mysqld 以 unknown variable
> 直接 Abort（QA 已实测），因此它**只能**在插件加载之后用 `SET GLOBAL` 打开，
> **不得**写成 mysqld 命令行参数。
>
> ⚠️ 官方口径：源端在 `rpl_semi_sync_master_timeout` 内未收到 ACK ⇒ **该笔事务降级为异步**
> （`Rpl_semi_sync_master_no_tx` +1），随后源端**持续运行在异步模式**。因此真实影响是
> 「降级那一笔出现一次最长 3s 的写停顿 + 源端此后静默异步降级」，而非「每个写事务都停顿」。
> 验收必须以 `Rpl_semi_sync_master_status = ON` 与 `Rpl_semi_sync_master_clients ≥ 1` 为准
> （§16.4.6 Q13g）——`mysql-replica-init` 的**动作 5** 会直接打印这两组状态供 QA 取证。
