# 本地容器运行验证报告（2026-12-09）

## 1. 环境

| 项 | 值 |
|---|---|
| 宿主机 | Windows 10.0.19045，Docker Desktop 4.98.0 / Engine 29.9.2（Linux 容器） |
| Node / pnpm | v22.23.2 / 9.12.0 |
| 部署形态 | `DEPLOY_MODE=single`，compose 第一期拓扑 |
| 访问入口 | `http://127.0.0.1:8443`（nginx 容器内 80） |
| 运行容器 | keimai-mysql-master、crm-redis-master-1、keimai-api-1、keimai-ws-1、keimai-scheduler、crm-nginx-1 |

MinIO 未启动：`minio/minio`、`minio/mc` 的目标 tag 在 Docker Hub 直连与 `docker.1ms.run`、`docker.m.daocloud.io`、`hub.rat.dev`、`dockerproxy.net`、`quay.io` 均拉取失败（not found / denied / 401）。MinIO 不在 API 启动依赖里（`MinioService.initializeBuckets` 无启动调用），因此只影响模板附件上传路径。

## 2. 数据库初始化

`docker compose up -d mysql-master redis-master` 首次初始化即通过，收尾断言：

```
[KM_MIGRATE_CHECK] 表37/台账11/配置31/模板3/快照3/外键0/触发器1 = 37/11/31/3/3/0/1
KM_MIGRATE_OK: V2.1 migration chain complete
```

MySQL 健康闸门（compose healthcheck）随之为 healthy。

## 3. 冒烟结果

`tests/local_smoke.ps1`：**34 项断言全部通过（PASS=34 / FAIL=0）**。

| 分组 | 覆盖点 |
|---|---|
| 健康 | `/health` code=0 |
| 认证 | 三角色（ADMIN/SUPERVISOR/SALES）登录 |
| RBAC | SALES 导入客户被拒 |
| 导入 | ADMIN 导入 2 条成功；重复手机号跳过计数=1 |
| 数据范围 | SALES 看不到未分配给自己的客户 |
| 抢领 | 本人抢领成功；他人用旧 version 抢领返回 40910 |
| 脱敏 | SALES 详情 `phonePlain=null`；ADMIN 详情返回明文 |
| 通话 | 令牌签发 → 45s 判定有效 → 重复上报幂等 → 10s 判定无效 → 篡改快照返回 40914 |
| 结算 | 即时重算生成 DRAFT → CONFIRMED → PAID → 回退被拒 40915 |
| 看板/模板/日志 | 看板、模板列表、操作日志、SALES 访问日志被拒 |
| 令牌吊销 | 登出后 accessToken 被拒；登出后 refreshToken 被拒；旋转后旧 refreshToken 重放被拒 |

WebSocket：`tests/ws_smoke.js` 通过 nginx 连接 `/km`，触发导入后收到 `km:event` 的 `import.finished`，链路 nginx → ws-1 → Redis Pub/Sub → 客户端打通。

库内落账抽查：

```
call_session:  45s → is_valid=1, is_counted_performance=1
               10s → is_valid=0, reason=BELOW_THRESHOLD
performance_result: 2026-12 / sales 102 / valid_calls=1 / target=660 / payable=15.15 / PAID
```

## 4. 本次修复

1. `packages/shared/dist` 为 11 月旧产物，缺 `SOCKET_EVENT_NAME`，导致 `@keimai/api` 类型检查 TS2305。已重建 shared。
2. `performance.entity.ts` 的 `PerformanceRuleEntity.scopeType` 缺少 `name: 'scope_type'`，运行时 SQL 报 `Unknown column 'PerformanceRuleEntity.scopeType'`，`GET /performance/rules` 与结算接口 500。已修复并重建镜像。单测全用 mock 仓储，未覆盖到真实列名。
3. 新增 `.dockerignore`（原仓库缺失）：排除 `node_modules`、`dist`、`.env` 等，避免构建上下文过大和密钥入镜像。
4. **登出/轮换黑名单失效**：`InMemoryTokenBlacklist` 在 AuthModule 与 AppModule 各注册一份，`logout` 写入与全局守卫读取不是同一实例；且内存实现无法跨容器。改为 `TOKEN_BLACKLIST` 单例 + `RedisTokenBlacklist`（键 `km:token:blacklist:{tokenId}`，EX 过期，Redis 故障时本进程兜底），并在 `refresh()` 内显式自查黑名单（`/auth/refresh` 是 `@Public`，不经过守卫）。拉黑 TTL 由固定的 7200s 改为覆盖 refresh 有效期 604800s。
5. **`/health` 双层信封**：`HealthController` 改为只返回业务载荷，信封交给全局 `ResponseInterceptor`，响应恢复为单层 `{code,message,data}`。

修复后实测（跨进程）：

```
api-1 登录 → ws-1 访问 code=0
api-1 登出 → ws-1 同一令牌 code=40101
Redis: km:token:blacklist:{tokenId} ttl≈604800
```

## 4.1 本次改动文件

| 文件 | 改动 |
|---|---|
| `apps/api/src/common/guards/token-blacklist.ts` | 新增：`TOKEN_BLACKLIST` 令牌、`RedisTokenBlacklist`、`InMemoryTokenBlacklist` |
| `apps/api/src/common/guards/token-blacklist.spec.ts` | 新增：跨实例可见性、Redis 故障降级、TTL |
| `apps/api/src/common/guards/jwt-auth.guard.ts` | 改为注入 `TOKEN_BLACKLIST`；`revoke(tokenId, ttl)`；新增 `isRevoked` |
| `apps/api/src/common/common.module.ts` | 唯一注册并导出 `TOKEN_BLACKLIST` |
| `apps/api/src/modules/auth/auth.module.ts` | 移除重复注册的 `InMemoryTokenBlacklist` |
| `apps/api/src/modules/auth/auth.service.ts` | refresh 自查黑名单；登出/旋转 TTL 覆盖 7d |
| `apps/api/src/config/jwt.config.ts` | 新增 `ttlToSeconds` |
| `apps/api/src/app.module.ts` | `/health` 改为返回裸载荷；移除重复 provider |
| `apps/api/src/modules/performance/performance.entity.ts` | `scopeType` 补 `name: 'scope_type'` |
| `apps/api/src/app.module.spec.ts` | 列名映射静态检查允许 @Column 与属性间夹装饰器 |
| `apps/api/src/modules/auth/auth.service.spec.ts` | 新增 3 条 refresh/登出用例 |
| `.dockerignore` | 新增 |
| `tests/local_smoke.ps1`、`tests/ws_smoke.js`、`tests/local_runtime_validation.md` | 新增 |

回归：`typecheck` 0 错误；`vitest` **19 文件 / 153 用例全绿**（原 146）。

## 5. 待修缺陷（按影响排序）

| # | 位置 | 现象（证据） | 影响 |
|---|---|---|---|
| C | `deploy/nginx/nginx.single.conf` | upstream 在启动时解析并缓存容器 IP。重建 api-1 后 nginx 仍连旧 IP，实测 502，直到 `docker compose restart nginx` | 每次滚动更新需重载 nginx，否则 502 |
| D | `scheduler.module.ts` + `app.module.ts` | `ScheduleModule.forRoot()` 在 api-1 / ws-1 / scheduler 三个进程都装配；`running` 只是进程内标志 | 每月 1 日三个进程同时跑 J-01，靠数据库幂等兜底，存在并发竞争 |
| E | `call-report.service.ts` | 上报只落库 `checksum`，从未校验；`phoneHash` 只与 callToken 台账比对，未与客户盲索引比对 | 报文签名与号码一致性可绕过，属安全缺口 |
| F | `customer.service.ts:287-306` | 回收时 `last_return_from_sales_id` 写成操作人（`operatorId`），而非原归属业务员 | ADMIN 回收后，原业务员的 24h 冷却不生效 |
| G | `call.controller.ts:73-86` | SUPERVISOR 未传 `salesId` 时返回全部通话；`detail` 只拦 SALES | 主管可越权查看非所辖业务员通话 |

## 6. 复验命令

```powershell
# 容器状态
docker compose ps

# 端到端冒烟（需先写入测试账号，见 tests/local_smoke.ps1 头部说明）
pwsh -File tests/local_smoke.ps1

# WebSocket
$t = (Invoke-RestMethod -Uri http://127.0.0.1:8443/api/v1/auth/login -Method Post -ContentType application/json -Body '{"account":"admin_test","password":"Test@12345"}').data.accessToken
node tests/ws_smoke.js $t ws-check-1
```

测试账号（仅本机容器库，可重复执行 `tests/local_seed_users.sql` 重建）：

| 账号 | 密码 | 角色 | id | 备注 |
|---|---|---|---|---|
| `admin_test` | `Test@12345` | ADMIN | 100 | |
| `sup_test` | `Test@12345` | SUPERVISOR | 101 | |
| `sales1` | `Test@12345` | SALES | 102 | supervisor_id=101 |
| `sales2` | `Test@12345` | SALES | 103 | supervisor_id=101 |

基线 `admin`（id=1）按迁移设计保持 `status=0` 禁用，无可用密码。

重置数据库（`docker compose down -v`）后需重新导入：

```powershell
$pwd = docker exec keimai-mysql-master printenv MYSQL_ROOT_PASSWORD
Get-Content tests/local_seed_users.sql -Raw | docker exec -i keimai-mysql-master mysql -uroot -p"$pwd" -D keimai
```
