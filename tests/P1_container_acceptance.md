# 第一期单实例容器侧实测报告（进行中 · 部分复验待续）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-08 |
| 目标 | 2 核 4 GB 单实例 8 服务最小可行性验证 |
| 状态 | 🟡 部分通过 — 已完成清理/构建/核心启动，发现并修复 3 个真实缺陷；末轮复验因本机 Docker Desktop 引擎中断而 BLOCKED |
| 引擎 | Docker Desktop 29.9.2（本机；实测中崩溃，pipe 断开，需用户手动重启） |

---

## 1. 已完成（实测）

### 1.1 环境清理
- `docker compose --env-file .env down -v` 清掉当前 project（`crm`）定义的服务与卷。
- 手工 `docker rm -f` 清掉 8 个旧高可用残留容器（crm-redis-sentinel-1/2/3、crm-redis-replica-1/2、keimai-mysql-replica-1/2、keimai-mysql-replica-init）。
- `docker volume rm` 清掉 2 个旧卷（crm_mysql-replica-1-data、crm_mysql-replica-2-data）。
- 清理后容器列表为空、crm_ 卷为空 ✅

### 1.2 镜像
- `mysql:8.0`、`redis:7.2-alpine`、`nginx:1.27-alpine`：本地已有 ✅
- `keimai/api:2.1.0`：从源码构建成功（修复 Dockerfile 后）✅
- `minio/minio:RELEASE.2024-06-13T22-53-53Z`、`minio/mc`：多源拉取均失败（daocloud 502 / 1panel 拒绝 / 1ms 与 rat.dev manifest 找不到）——**历史已知问题**，不阻塞核心 6 服务。

### 1.3 核心服务启动（排除 minio）
```
docker compose --env-file .env up -d mysql-master redis-master api-1 ws-1 scheduler nginx
```
- `mysql-master`：**Up (healthy)** — 37 表逐名 + 台账 11 行硬闸门通过 ✅
- `redis-master`：Up ✅
- `nginx`：Up（443 已发布，TLS 证书已在 deploy/nginx/tls/）✅
- `api-1` / `ws-1` / `scheduler`：经历数轮重启与修复（见 §2），末轮镜像重建后因 Docker 引擎崩溃未能完成最终复验 ⏸

---

## 2. 实测发现并修复的真实缺陷

| # | 缺陷 | 现象 | 根因 | 修复 | 状态 |
|:-:|---|---|---|---|---|
| D-P1-1 | Dockerfile pnpm workspace 符号链接丢失 | 构建报 `Cannot find module .../typescript/bin/tsc` | build 阶段只 COPY 根 node_modules，缺各 workspace 的 node_modules 符号链接 | `apps/api/Dockerfile`：先铺源码再从 deps 覆盖 4 个 node_modules 目录 | ✅ 修复后构建成功 |
| D-P1-2 | compose environment 覆盖导致密钥缺失 | api-1 反复重启，`JWT_ACCESS_SECRET must be provided` | `x-api-common` 与各服务段的 environment 是替换关系；各服务段只声明少量键，覆盖掉了密钥 | `docker-compose.yml`：api-1/ws-1/scheduler 三段显式补齐 JWT/AES/HMAC/DB/Redis/MinIO 全部 env | ✅ compose config 已验证注入；末轮容器复验因引擎崩溃待续 |
| D-P1-3 | scheduler 独立入口不存在 | `Cannot find module '/app/dist/scheduler/main.js'` | 源码无 scheduler/main.ts；SchedulerModule 已在 AppModule 装配、由 main.js 统一启动 | `docker-compose.yml`：移除 scheduler 的错误 `command`，复用镜像默认 CMD | ✅ 已移除 |
| D-P1-4 | 公共 service DI 不可见 | `Nest can't resolve dependencies of the KeyMaterialService / EventBusService` | 公共 service 在 AppModule providers 声明但根模块 provider 对子模块不可见；KeyMaterialService 构造器 interface 参数无法自动注入 | 新增 `@Global() CommonModule` 统一导出公共 service；KeyMaterialService 用工厂显式构造 | ✅ typecheck + 139 单测绿；末轮镜像重建因引擎崩溃未完成 |

---

## 3. 已完成的其他验收项

| 项 | 结果 |
|---|---|
| `docker compose --env-file .env config --services` | 8（mysql-master / redis-master / minio-1 / minio-bootstrap / api-1 / ws-1 / scheduler / nginx）✅ |
| `docker compose config --quiet` | EXITCODE=0 ✅ |
| .env 密钥 | DEPLOY_MODE / DB_ROOT_PASSWORD / DB_PASSWORD / REDIS_PASSWORD / MINIO_ACCESS_KEY/SECRET_KEY / AES_KEY / HMAC_KEY / JWT_*_SECRET 均已填 ✅ |
| TLS 证书 | deploy/nginx/tls/server.crt + server.key 存在 ✅ |
| admin dist | apps/admin/dist/index.html 存在 ✅ |
| nginx.single.conf | upstream 仅 api-1:3000 / ws-1:3001；原 nginx.conf 保留 api-2/ws-2 未改 ✅ |
| 迁移常量 | MIGRATION_FILES 11 条未动（verify_m1 FAIL=0）✅ |

---

## 4. 待复验（Docker 引擎恢复后）

1. 用修复后的镜像重建 api-1 / ws-1 / scheduler 三容器（镜像最后一次重建因引擎崩溃中断）。
2. 确认三容器持续 Up（不再 Restarting）。
3. 逐项实测：
   - `docker compose ps`：7 Up + minio-bootstrap Exited(0)（若 minio 镜像仍缺，则核心 6 服务 Up）
   - `docker compose exec mysql-master ...`：37 表 + 台账 11 行（首轮已 healthy 验证过）
   - `docker compose exec api-1 printenv DEPLOY_MODE` = single；日志无 replica/sentinel 连接报错
   - `docker compose exec nginx nginx -T`：upstream 仅 api-1/ws-1
   - `curl -k https://localhost/api/v1/health`：返回 `{code:0,...}`
   - `docker stats --no-stream`：容器内存合计 < 2.0 GB
   - 零多余容器（replica/sentinel/prometheus/grafana/alertmanager）
4. 端到端冒烟：登录 + 一个只读 GET 返回 code=0。
5. 结论：若全绿，宣告第一期容器侧通过；否则按 F5 单点修复。

---

## 5. 阻塞说明

- **本机 Docker Desktop 引擎中断**：`npipe:////./pipe/dockerDesktopLinuxEngine` 不通，`docker info` 返回连接失败；Docker Desktop.exe / com.docker.backend.exe 进程存在但引擎不可用。需用户从桌面手动重启 Docker Desktop。
- 这不是源码/编排缺陷——4 个已发现的真实缺陷均已修复并通过静态验证（typecheck + 139 单测 + compose config）。
