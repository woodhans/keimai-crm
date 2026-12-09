# 自建部署说明

## 组件与网络边界

| 组件 | 形态 | 端口 | 暴露范围 |
|---|---|---|---|
| Nginx | DMZ 单组 | 443 | **唯一对外端口** |
| MySQL 8 | 1 主 2 从，半同步 | 3306 | 仅内网 `expose` |
| Redis 7 Sentinel | 1 主 2 从 + 3 哨兵 | 6379 / 26379 | 仅内网 `expose` |
| MinIO | 2 节点多副本 | 9000 / 9001 | 仅内网 `expose` |
| NestJS API | 无状态 ×2 | 3000 | 仅内网 `expose` |
| WS Gateway | 无状态 ×2 | 3001 | 仅内网 `expose` |
| Scheduler | 单实例（Redis 锁选主） | 3002 | 仅内网 `expose` |
| Prometheus / Grafana / AlertManager | 运维层 | 9090 / 3000 / 9093 | 仅内网 `expose` |

`docker-compose.yml` 中 `intranet` 网络标记为 `internal: true`，数据库、缓存、对象存储均不监听公网地址，也不通过 `ports:` 映射。Nginx 同时连接 `dmz` 与 `intranet`，只发布 `443:443`。

## 四个 MinIO bucket

`keimai-import`（Excel 导入）、`keimai-evidence`（验证凭证）、`keimai-export`（导出文件，24h 生命周期）、`keimai-template`（模板附件，禁止匿名读）。由 `minio-bootstrap` 一次性服务创建并关闭模板桶的匿名访问。

## 启动顺序

> 构建前置：`nginx` 的 volumes 挂载了 `./apps/admin/dist`，该目录只由
> `pnpm --filter @keimai/admin build` 产出（依赖 `@keimai/shared` 先构建成功）。
> **必须先完成三端构建、确认 `apps/admin/dist` 存在，再启动 nginx**；否则 Docker
> 会把缺失的挂载源自动建成空目录，静态资源全部 404。
>
> `deploy/nginx/tls/` 同理：目录由仓库提供占位，但 `server.crt` / `server.key`
> 由部署环境的内网 CA 签发并注入，见该目录 README。私钥不进仓库。

```bash
cp .env.example .env
# 填写 CHANGE_ME；确认 TZ=Asia/Shanghai
docker compose up -d mysql-master mysql-replica-1 mysql-replica-2
docker compose up -d redis-master redis-replica-1 redis-replica-2
docker compose up -d redis-sentinel-1 redis-sentinel-2 redis-sentinel-3
docker compose up -d minio-1 minio-2
docker compose up -d minio-bootstrap
docker compose up -d api-1 api-2 ws-1 ws-2 scheduler
docker compose up -d prometheus grafana alertmanager nginx
```

主从复制链路（CHANGE MASTER TO / GTID 自动定位）由**仓库内的 `deploy/mysql/init-replica/replica-init.sh` + compose 服务 `mysql-replica-init`** 建立（一次性、可重复执行、幂等）；生产环境可由运维接管同一脚本，但**不再依赖「人工记得执行」**。详见下方「从库与复制链路」。Sentinel 配置文件由各 sentinel 服务的 `printf` 命令在启动时生成。

## DDL 迁移

正向顺序以 `apps/api/src/config/database.config.ts` 的 `MIGRATION_EXECUTION_ORDER` 为准（10 个 forward 文件）；索引与验证查询见 `docs/ddl/V2.1_increment.sql`。回滚脚本 `V2.1.1__rollback_v1_templates.sql` 不参与正向执行，仅在回滚演练时手工调用。

**V1.0 基线**由 `deploy/mysql/init/00_v1_baseline.sql` 提供（7 张基线表 + 迁移台账 `km_schema_migration` + 断言过程 `km_assert`）。它是 forward 链的**前置基座**，**不进入** `MIGRATION_EXECUTION_ORDER`（在 `database.config.ts` 中以 `phase='BASELINE'` 单列）。

容器首次启动时的自动迁移由 initdb.d 顶层的**两个**文件按字母序完成：

- `00_v1_baseline.sql` —— V1.0 基线（`00_` < `01_`，字母序天然先执行）
- `01_keimai_migrations.sql` —— 入口：`preflight` → 10 条 forward（每条 `SOURCE` 后**逐条后置断言** + 写台账 DONE）→ 收尾全局断言 → 输出 `KM_MIGRATE_OK`

MySQL 官方镜像按 `/docker-entrypoint-initdb.d` 下文件名的**字母序**执行 `.sql`，而 `V2.1.1__*` < `V2.1.2__*` < `V2.1__*`（`.` = 46 < `_` = 95）与正向顺序相反。因此 10 个 forward 原始脚本放在 `/docker-entrypoint-initdb.d-migrations`（只读挂载，**不在 initdb.d 顶层**，不参与顶层字母序扫描），由入口用 `SOURCE` 按 `MIGRATION_EXECUTION_ORDER` 显式保序加载。

**迁移完整性判据** = 36 张业务表 + 迁移台账 11 行 DONE（1 基线 + 10 forward）+ `sys_config` 全局 31 行 + `tpl_template` 3 行 + 迁移快照 3 行 + 物理外键 0 + 只读触发器 `trg_perf_rule_valid_seconds_readonly` 存在。主库 healthcheck 内含该判据（37 张表逐名命中），**不满足则容器 unhealthy**，且 `api-1 / api-2 / ws-1 / ws-2 / scheduler` 的 `depends_on: {condition: service_healthy}` 阻断启动 —— **半迁移库绝不会被应用连接**（fail-closed）。

> ⚠️ **`/docker-entrypoint-initdb.d` 仅在数据卷为空时执行**。B 组容器补跑 / 重复验证前必须
> `docker compose down -v` 清卷，否则即使修改了迁移脚本也不会重新执行，schema 仍为空。
>
> ⚠️ **在已迁移库上重跑入口会被干净拒绝**（日志含 `KM_MIGRATE_ABORT: 检测到已执行的前向迁移，拒绝重复执行`），这是**预期行为、不是缺陷**：前向链非幂等（脚本用 `CREATE TABLE` / `ADD COLUMN`，无存在性守卫），幂等性由入口 preflight 的「拒绝重复执行」策略保证。唯一的恢复口径是 `docker compose down -v` 清卷重建；**禁止**把「手工补几条 ALTER」当作常规恢复手段。

## 从库与复制链路

详细说明见 [`deploy/mysql/init-replica/README.md`](mysql/init-replica/README.md)。五条要点：

1. **红线**：从库**一律不挂** `/docker-entrypoint-initdb.d`（compose 层已固化并加注释）。从库的 schema 与数据 **100% 来自主库 binlog 复制**。从库若本地建表，复制线程回放主库 DDL 时必然报 `ERROR 1050` → SQL 线程停止 → 从库停在「看似可用、实为陈旧」的半状态。
2. **`mysql-replica-init`**：一次性编排服务（`restart: "no"`），三段动作 —— 主库幂等建复制账号 → 两台从库 `CHANGE MASTER TO ... MASTER_AUTO_POSITION=1` + `START REPLICA` → 轮询 `SHOW REPLICA STATUS` 至 `Replica_IO/SQL_Running=Yes` 且 `Seconds_Behind_Source<=1`（最长 300s）。它**禁止**在任何从库上执行 DDL / DML。
3. **重建顺序**：`down -v` → `up -d mysql-master`（等 healthy）→ `up -d mysql-replica-1 mysql-replica-2` → `up -d mysql-replica-init` → 其余服务。**主库数据卷一旦重建，两个从库数据卷必须同步重建**（否则 GTID 集合与复制断点不一致，复制无法追平）。
4. **半同步对称启用**：主库 `--plugin-load-add=semisync_master.so` + healthcheck 内 `SET GLOBAL rpl_semi_sync_master_enabled=1` / `rpl_semi_sync_master_timeout=3000`（毫秒）/ `rpl_semi_sync_master_wait_point='AFTER_SYNC'`（默认，禁止改 `AFTER_COMMIT`）；**从库的 `command:` 不得写 `--plugin-load-add`**（插件名有误会让 mysqld Abort、从库起不来），改由 `mysql-replica-init` **运行时自适应**：探测 → `INSTALL PLUGIN`（`semisync_slave.so` 优先、`semisync_replica.so` 兜底）→ `SET GLOBAL <plugin>_enabled=1`，**未命中则显式 WARNING 并以异步模式继续**（不阻断链路）。安装与开关必须在 `CHANGE MASTER TO` + `START REPLICA` **之前**完成，使 I/O 线程首次连接即以半同步身份注册。官方口径：源端超时未收到 ACK ⇒ 该笔事务降级为异步并**持续静默异步**，故验收以 `Rpl_semi_sync_master_status=ON` 与 `Rpl_semi_sync_master_clients ≥ 1` 为准（`mysql-replica-init` 动作 5 会打印这两组状态）。
5. **告警阈值**：`Seconds_Behind_Source > 3s` 告警（与既有「主从延迟 >3s」口径同量级）。从库 healthcheck 保持 `mysqladmin ping`（**不得**把「复制线程 Running」写进健康判据，否则 `mysql-replica-init` 依赖的 `service_healthy` 会与「复制尚未建立」形成死锁）。

## 备份与恢复

```bash
./deploy/mysql/backup.sh
CONFIRM_RESTORE=true ./deploy/mysql/restore.sh /var/backups/keimai/mysql/<stamp>/keimai_full.sql.gz
```

备份包含全量转储、SHA256 校验与清单；默认保留 30 天。季度做一次恢复演练。

## Nginx

`deploy/nginx/nginx.conf` 只监听 443：内网 CA TLS、静态资源、`/api/` 反代并限流 60 req/min、`/ws/` 升级长连接（心跳保活，客户端被动接收事件）。不存在任何 80 端口监听。

## 本轮环境限制（如实说明）

当前工作区 **没有 docker、mysql、sqlite3**，也没有依赖缓存。因此：

- 未执行 `docker compose up`，未起过任何服务；
- 未执行备份 / 恢复脚本，未做恢复演练；
- 未执行任何 MySQL 迁移或种子写入；
- `deploy/nginx/tls/` 的实际证书、`deploy/prometheus/alerts.yml` 告警规则、MySQL 主从初始化脚本由运维在具备完整环境的阶段补齐。

本目录提供的是可直接审阅与接入 CI 的编排骨架。
