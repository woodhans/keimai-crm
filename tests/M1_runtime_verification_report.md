# M1 第一批 · 第 8 节「真实环境项」补验报告（A 组 / B 组）

- 执行者：QA 工程师 严过关（Edward）
- 日期：2026-11-15（本轮）
- 上游：`tests/M1_verification_report.md` §8 的 14 项未验证清单
- 本轮定位：**补跑 A 组（不依赖 Docker daemon 的部分），B 组一律 BLOCKED**。持怀疑态度，只证明或证伪，不做橡皮图章。
- 本轮**未重跑** `tests/verify_m1.py` 静态契约（上一轮 101/101 PASS），**未重跑** `:app:assembleDebug`（上一轮 QA 已验证）。

---

## 0. 环境事实与红线遵守

| 事实 | 本轮处理 |
| --- | --- |
| `F:\works\CRM` 非 git 仓库 | 未执行任何 `git` 命令；「docs 未改动」历史不可证明 |
| Docker Desktop 29.9.2 / Compose v5.6.1，引擎未运行 | **只跑 `docker compose config` 系列（纯客户端）**；未 `up` / 未 `ps` / 未任何容器操作 / 未启动 Docker Desktop |
| 项目根 `.env` 不存在 | 未创建；默认值走 compose 内联 `${VAR:-CHANGE_ME}`。自定义变量探针用 `%TEMP%` 临时 env 文件 + `--env-file`，用完即删，**未写任何密钥到仓库** |
| 本地 MySQL 9.4（11 个业务库） | **零连接、零写操作**；所有迁移/DDL/回滚一律 BLOCKED，等容器内 MySQL 8.0 |
| 6379 被占用 | A1 已确认 Redis 全系仅 `expose`，不映射宿主端口，不与宿主冲突 |
| JDK | Android 命令仅在 `$env:JAVA_HOME='F:\MCLDownload\ext\jre-v64-220420\jdk22'` 当前 PowerShell 作用域内执行；未改全局 |
| 禁用项 | 未用 `New-Object -ComObject`、未调用 `wsl.exe`、未 `Start-Process`、未启动 GUI |
| 源码改动 | **未修改任何源码 / 构建配置 / compose / SQL / docs**；仅新建 `tests/` 下 3 个文件 |

> 环境噪声（如实登记，不影响结论）：执行 `pnpm` 脚本时沙箱多次提示 `wmic.exe` 在黑名单被拦截。相关命令仍完整执行并返回真实 EXITCODE/输出；本轮**未以任何方式尝试绕过**该拦截。`gradlew` 另有 `SDK XML version 4` 警告，与失败原因无关。

---

## 1. 结论速览

**ROUTE: Engineer**（本轮发现真实源码缺陷与配置缺陷，见 §5；QA 不代修）

- **① 现在能否宣告 M1 通过？ → NO。**
  14 项中 4 项 FAIL、9 项 BLOCKED、仅 1 项 PASS；且 §8 的 M1 退出条件汇总项（第 13 项）仍 BLOCKED。
- **② 能否放行 T-04（阈值快照链）？ → NO。**
  T-04 依赖迁移执行、staging DDL、V1.0 模板 SHA2 比对与回滚演练（第 6/8/9 项）全部 BLOCKED；且当前 `pnpm build` / `pnpm typecheck` / `pnpm test` 均非绿灯，连 M1 自身的三端构建门槛都未过。

**测试轮次控制**：本轮为第 1 轮（编写/执行 → 分析 → 路由）。发现源码 bug → 路由 Engineer，等待修复；本轮不自行改源码。Engineer 修复后再跑第 2 轮回归，最多 2 轮。

---

## 2. 14 项逐项表格

状态取值：`PASS` / `FAIL` / `BLOCKED` / `SKIP`。**BLOCKED 不计入 FAIL，也绝不计入 PASS。**

| # | 原清单原文（§8） | 本轮状态 | 真实命令与 EXITCODE | 证据 / BLOCKED 原因 |
| --- | --- | --- | --- | --- |
| 1 | 三端真实 build（pnpm build / NestJS / Vite / Gradle assembleRelease） | **FAIL** | `pnpm build`=2；`pnpm --filter @keimai/api build`=0；`pnpm --filter @keimai/admin build`=2；`gradlew :app:assembleRelease --console=plain`=1 | `apps/api/dist` 产出；`apps/admin/dist` 缺失；release 卡在 `:app:validateSigningRelease`。详见 §3.6 |
| 2 | pnpm install 与依赖解析（派工单明令禁止执行） | **PASS** | `pnpm install`=0（26.1s）；`pnpm install --frozen-lockfile`=0；`pnpm list -r --depth 0`=0 | 生成 `pnpm-lock.yaml` 324777 B / lockfileVersion 9.0；4 个 importer 依赖树完整；日志无 peer/解析冲突。详见 §3.2 |
| 3 | TypeScript 类型检查 tsc / pnpm typecheck | **FAIL** | `pnpm typecheck`=2；逐包 `tsc --noEmit`：shared=2 / api=0 / admin=2 | 真实类型错误 `TS1355` @ `packages/shared/src/utils/dedup.util.ts:11`（非骨架缺失）。详见 §3.3 |
| 4 | ESLint / Prettier / ktlint / detekt 静态检查 | **FAIL** | `eslint`×3 = 0/0/0；`prettier --check`=**1**；`gradlew :app:ktlintCheck :app:detekt`=0 | Prettier 报 35 文件未格式化；ktlint/detekt 虽 BUILD SUCCESSFUL，但所有 source set `NO-SOURCE`（仓库 0 个 `.kt`），属**空跑**，不构成通过。详见 §3.4 |
| 5 | Vitest / Jest / JVM 单元测试真实执行 | **FAIL** | `pnpm test`=2；`find` 测试用例（`*.test.*` / `*.spec.*`）=**0** | **0 用例，运行器无可测对象**（缺口，不是通过）；且 vitest 误载仓库父目录 `F:\works\vite.config.js` 报 `laravel-vite-plugin` 缺失。详见 §3.5 |
| 6 | MySQL 8 上真实执行 11 个迁移脚本与种子写入 | **BLOCKED** | 未执行（禁止） | 需 Docker 引擎 + **容器内 MySQL 8.0**；禁止用本地 MySQL 9.4 代跑（11 个业务库红线）。详见 §4 |
| 7 | staging DDL 评审（SHOW CREATE TABLE / information_schema 实测） | **BLOCKED** | 未执行（禁止） | 依赖第 6 项迁移结果 |
| 8 | V1.0 三条模板迁移前后 SHA2 逐字比对 | **BLOCKED** | 未执行（禁止） | 需容器内 MySQL 8.0 + 存量 V1.0 数据 + `V2.1.1__migrate_v1_templates.sql` 真实执行 |
| 9 | 回滚演练（km_rollback_v1_templates 过程真实 CALL + 重跑迁移） | **BLOCKED** | 未执行（禁止） | 依赖第 6/8 项；须在容器内 MySQL 8.0 执行 |
| 10 | docker compose config / 容器真实启动 / 主从复制与 Sentinel failover | **BLOCKED**（静态 config 部分 PASS） | `config --quiet`=0 / `--services`=0 / `--format json`=0 / 临时 `--env-file` 探针=0 | 静态 config 已真实跑通（A1，并发现 2 项 FAIL 缺陷）；容器启动/复制/failover 需 Docker 引擎。详见 §3.1 / §4 |
| 11 | CI 流水线绿灯（.gitlab-ci.yml 仅做静态文本检查） | **BLOCKED** | 静态审查 `.gitlab-ci.yml`（本机无 GitLab Runner） | 需 GitLab Runner 或等价 CI 环境；静态审查发现 4 项问题。详见 §3.7 |
| 12 | 100 并发抢领、看板 ≤60s、导出 42203 命中率等运行时性能门槛 | **BLOCKED** | 未执行（客观上不可测） | 需 T-04 之后真实 API/业务实现 + 全部容器运行 + 种子/压测数据；**不编造压测数字**。详见 §3.8 |
| 13 | M1 退出条件中依赖真实环境的部分（三端 build、staging DDL、迁移前快照、回滚演练、CI 绿） | **BLOCKED** | 未执行（禁止） | 汇总项，依赖 6/7/8/9/10/11 全部完成 |
| 14 | docs/ 既有文档「未被改动」——工作区无 .git，无基线哈希可比，无法证明 | **BLOCKED**（历史不可追认；已建立前向基线） | `python tests/verify_m1_runtime.py` → 生成 `tests/docs_baseline.sha256`（EXITCODE=1 因 A1 有 FAIL；A8 本身 PASS）；`--verify-docs`=0 | 14 个 `.md`/`.html`/`.sql` 的 SHA256+字节数基线已建立并做负向自证；**只能用于未来比对，不能追认历史**。详见 §3.8 |

**计数：PASS=1 / FAIL=4 / BLOCKED=9 / SKIP=0（合计 14）。**
**动态断言（脚本实时重跑）：PASS=9 / FAIL=2 / BLOCKED=0。**

---

## 3. A 组逐类真实执行证据（stdout / stderr 关键行）

### 3.1 A1 · `docker compose config` 静态解析（不需要 daemon）

```
docker --version            -> Docker version 29.9.2, build a82e528
docker compose version      -> Docker Compose version v5.6.1
docker compose -f F:\works\CRM\docker-compose.yml config --quiet      EXITCODE=0   stdout/stderr 均为空
docker compose -f ... config --services                                EXITCODE=0   21 行
docker compose -f ... config                                          EXITCODE=0   586 行（完整展开）
docker compose -f ... config --format json                             EXITCODE=0   20450 B，stderr 空
docker compose --env-file %TEMP%\m1_qa_probe.env -f ... config --format json  EXITCODE=0   stderr 空
```

**`config --services` 21 个服务**：`alertmanager, api-1, api-2, grafana, minio-1, minio-2, minio-bootstrap, mysql-master, mysql-replica-1, mysql-replica-2, nginx, prometheus, redis-master, redis-replica-1, redis-replica-2, redis-sentinel-1/-2/-3, scheduler, ws-1, ws-2`

**9 种镜像**：`mysql:8.0`、`redis:7.2-alpine`、`minio/minio:RELEASE.2024-06-13T22-53-53Z`、`minio/mc:RELEASE.2024-06-12T14-09-53Z`、`keimai/api:2.1.0`（含 build）、`nginx:1.27-alpine`、`prom/prometheus:v2.53.0`、`grafana/grafana:11.1.0`、`prom/alertmanager:v0.27.0`

**展开后关键行（完整 config 输出）**：
```yaml
      TZ: Asia/Shanghai                    # 21/21 服务均有；mysql-* 经 x-mysql-common 的 <<: *tz 继承
    ports:
      - mode: ingress
        target: 443
        published: "443"                  # 全文件唯一一处 ports:，属于 nginx
        protocol: tcp
    expose:
      - "3306"                            # mysql-master/replica-1/replica-2
      - "6379"                            # redis-master/replica-1/replica-2（不映射宿主，6379 占用不冲突）
      - "26379"                           # redis-sentinel-1/2/3
      - "9000"/"9001"                     # minio-1/2
      - "3000"/"3001"/"3002"              # api/ws/scheduler/grafana
      - "9090"/"9093"                     # prometheus/alertmanager
      - type: bind
        source: F:\works\CRM\deploy\mysql\init
        target: /docker-entrypoint-initdb.d
        read_only: true
      - type: bind
        source: F:\works\CRM\deploy\nginx\tls
        target: /etc/nginx/tls
        read_only: true
volumes:                                  # 8 个命名卷，全部在末尾声明
  grafana-data / minio-1-data / minio-2-data / mysql-master-data /
  mysql-replica-1-data / mysql-replica-2-data / prometheus-data / redis-master-data
```

**断言结果**：

| 断言 | 结果 | 实测 |
| --- | --- | --- |
| ① 所有服务注入 `TZ=Asia/Shanghai` | PASS | 21/21；`x-tz: &tz` 经 `<<: *tz` 继承，mysql-master/replica 属继承非显式重复，**未误报** |
| ② 只有 nginx 用 `ports:` 暴露 443 | PASS | 含 `ports` 的服务=`['nginx']`，`published=443/target=443`；19 个服务用 `expose`；无宿主端口映射 |
| ③ `deploy/mysql/init` 宿主目录存在 | **FAIL** | 目录**不存在**（`deploy/mysql/` 下只有 `backup.sh`/`restore.sh`）；且 11 个迁移 SQL 实际在 `apps/api/src/migrations/`，未接入 initdb 目录 |
| ④ 命名卷全部声明 | PASS | 引用 8 / 声明 8 / 未声明 0 |
| ⑤ `depends_on` 无环、healthcheck 存在 | PASS（附缺口） | 无环、无悬空依赖；`service_healthy` 的唯一目标 `mysql-master` 有 healthcheck。但 healthcheck 覆盖仅 **3/21**（只有 3 个 MySQL，经 `x-mysql-common` 继承），其余 18 个服务无探针 —— 属设计缺口登记，不判 FAIL |
| ⑥ `.env` 缺失时默认值展开 | PASS | 根 `.env` 不存在；compose 侧未解析 `${...}` 残留 **0**；`MYSQL_DATABASE=keimai`、`MYSQL_USER=keimai`；2 个密码类键按 `.env.example` 占位默认值展开（**值不打印**）；17 处 `$${...}` 为容器侧转义，属预期 |
| ⑦ 变量插值一致性（临时 `--env-file` 假值探针） | **FAIL** | 见下 |

**⑦ 探针实证（用 `%TEMP%` 假值 env 文件，值不落仓库、报告已脱敏）**：
```
redis-master.command       -> ['redis-server','--requirepass','<probe>','--appendonly','yes']     # ${...} compose 侧，取到探针值
redis-sentinel-1.environment -> ['TZ']                                                              # 只有 TZ
redis-sentinel-1.command   -> "... \"$${REDIS_PASSWORD:-CHANGE_ME}\" ..."                          # $${...} 容器侧，容器内回落 CHANGE_ME
minio-1.environment        -> MINIO_ROOT_USER=<probe>                                              # ${...} compose 侧
minio-bootstrap.environment-> ['TZ']
minio-bootstrap.command    -> "... \"$${MINIO_ACCESS_KEY:-CHANGE_ME}\" ..."                       # 容器内回落 CHANGE_ME
```
→ `.env` 未填时两边恰好都回落 `CHANGE_ME`，**看起来能跑**；一旦按生产把 `.env` 填成真实值，Sentinel 的 `auth-pass` 与 master 的 `requirepass` 不一致（failover 无法鉴权），MinIO `mc alias set` 用错凭据会永远重试、4 个 bucket 永不建立。这是**真实配置缺陷**，见 §5-D2。

> 附：`deploy/nginx/tls` 目录同样缺失，而 `deploy/nginx/nginx.conf:37-38` 明确引用 `/etc/nginx/tls/server.crt` 与 `server.key` → nginx 启动会失败（TLS 材料可能属部署期注入，但仓库无任何说明/占位，登记为启动阻塞项，见 §5-D4）。

### 3.2 A2 · `pnpm install` 与依赖解析

```
pnpm install                    EXITCODE=0    26.1s
# stdout（14 行，全文）：
Scope: all 4 workspace projects
Lockfile is up to date, resolution step is skipped
Already up to date
devDependencies:
+ @types/node 22.20.5
+ @typescript-eslint/eslint-plugin 7.18.0
+ @typescript-eslint/parser 7.18.0
+ eslint 8.57.1
+ prettier 3.10.1
+ turbo 2.11.11
+ typescript 5.9.3
Done in 26.1s
# stderr: 空；grep WARN|ERR|conflict|peer|deprecat -> (none)
pnpm install --frozen-lockfile  EXITCODE=0    "Lockfile is up to date ... Already up to date / Done in 26.2s"
pnpm list -r --depth 0          EXITCODE=0    4 个 importer，依赖树完整（api 26 项 / admin 14 项 / shared 3 项等）
```

- 产物：`pnpm-lock.yaml`（324777 B，`lockfileVersion: '9.0'`）、`node_modules/`、`apps/*/node_modules/`、`packages/shared/node_modules/`。
- **如实登记的异常**：首次 `pnpm install` 的日志是「Lockfile is up to date / Already up to date」，说明执行那一刻锁文件与 `node_modules` 已存在（极可能与并行 teammate 任务重叠），并非一次纯净的冷解析。本轮**未声称冷解析成功**，而是用 `--frozen-lockfile` 二次一致性校验 + `pnpm list -r --depth 0` 逐 importer 复核，两者均 EXITCODE=0 且依赖树完整，故判 PASS。
- workspace 自洽性：`pnpm-workspace.yaml` = `apps/*` + `packages/*` → 3 包 + 根 = 4 importer；根 `package.json` 的 `build/lint/typecheck/test/clean` → `turbo run X`，与 `turbo.json` 的 5 个 task 一一对应；3 个包均有 `build/typecheck/lint/test` script（`clean` 仅 shared 有，turbo 对缺 script 的包跳过，属正常）。**自洽，PASS**。
- 未修改任何 `package.json`。

### 3.3 A3 · TypeScript 类型检查

```
pnpm typecheck                                  EXITCODE=2
# 关键 stdout：
@keimai/shared:typecheck: src/utils/dedup.util.ts(11,34): error TS1355:
  A 'const' assertions can only be applied to references to enum members,
  or string, number, boolean, array, or object literals.
 Tasks:    0 successful, 2 total
Failed:    @keimai/shared#typecheck
 ERROR  run failed: command  exited (2)

逐包 tsc -p tsconfig.json --noEmit：
  packages/shared  EXITCODE=2  -> 1 个错误（TS1355 @ src/utils/dedup.util.ts(11,34)）
  apps/api         EXITCODE=0  -> 0 个错误
  apps/admin       EXITCODE=2  -> 1 个错误（../../packages/shared/src/utils/dedup.util.ts(11,34) 同一根因）
```

**逐错误判定（不笼统说 unrelated）**：这是 **1 个真实类型错误**，不是「骨架阶段尚未实现业务代码导致的预期缺失」。`dedup.util.ts:11` 把 `as const` 用在正则字面量上，TypeScript 明确拒绝（TS1355）。同一行号在 admin 复现，是因为 `tsconfig.base.json:23-25` 的 `paths` 把 `@keimai/shared` 映射到 `packages/shared/src/index.ts`，admin 因此直接编译了 shared 源码。
- `apps/api` 的 0 错误是**空通过（vacuous）**：api 当前只有 `app.module.ts` / `main.ts` / `config/*`，并未 import `@keimai/shared`，所以没有覆盖到该错误 —— 不能据此认为 api 类型安全。
- `packages/shared/dist` 有产物是因为 `tsc` 未设 `noEmitOnError`，**带错 emit，EXITCODE 仍是 2**。

### 3.4 A4 · 静态检查

```
eslint "src/**/*.ts"        (apps/api)      EXITCODE=0   无 error / 无 warning
eslint src --ext .ts,.tsx   (apps/admin)    EXITCODE=0   无 error / 无 warning
eslint src --ext .ts        (packages/shared) EXITCODE=0 无 error / 无 warning
prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"
                                            EXITCODE=1
 [warn] ...（35 个文件，含 apps/admin/src/App.tsx、apps/api/src/config/*.ts、
       packages/shared/src/**/*.ts、packages/shared/src/schemas/*.json）
 [warn] Code style issues found in 35 files. Run Prettier with --write to fix.
.\gradlew.bat :app:tasks --all --console=plain   EXITCODE=0  BUILD SUCCESSFUL in 11s
   -> 确认存在 ktlintCheck / detekt / test / testDebugUnitTest / lint 等任务
.\gradlew.bat :app:ktlintCheck :app:detekt --console=plain  EXITCODE=0  BUILD SUCCESSFUL in 1m 31s
 > Task :app:detekt NO-SOURCE
 > Task :app:runKtlintCheckOverMainSourceSet NO-SOURCE
 > Task :app:ktlintMainSourceSetCheck SKIPPED
 （全部 source set 均为 NO-SOURCE / SKIPPED，仅 :app:ktlintKotlinScriptCheck 执行了 .kts 脚本）
 3 actionable tasks: 3 executed
```

- **未配置项如实标注**：仓库**没有** `.prettierrc*` / `prettier.config.*`；根 `package.json` 只有 `format`（`prettier --write`），**没有 `prettier --check` 门禁**。本轮 `prettier --check` 是 QA 主动施加的检查，EXITCODE=1，35 文件未格式化 —— 这是规范性缺口，不是功能性代码缺陷，但按「真实执行」原则记为 FAIL。
- **空跑必须点破**：`mobile/app/src/` 实测只有 `AndroidManifest.xml` 与 `res/xml/network_security_config.xml`，**0 个 `.kt` 源文件**。ktlint/detekt 的 BUILD SUCCESSFUL 是 0 文件分析的空跑，**不构成静态检查通过**。
- 附带事实（不重复跑 assembleDebug）：上一轮 `app-debug.apk` 12,011,868 B 是在 0 个 Kotlin 源文件的前提下构建的，属工具链可构建，不等于业务代码已实现。
- **APK 内容级硬证据（QA 本轮独立扫描，未重跑构建）**：用 Python `zipfile` 直接读 `app-debug.apk`（12,011,868 B / 476 个条目 / 5 个 dex：`classes.dex`~`classes5.dex`，dex 合计 28,904,968 B）扫描 `Lcom/keimai/crm/`：
  ```
  classes2.dex: Lcom/keimai/crm/R$xml;  /  Lcom/keimai/crm/R;   （各 2 处引用）
  classes3.dex: Lcom/keimai/crm/BuildConfig;                    （2 处引用）
  ```
  构建产物侧 `mobile/app/build/generated/source/buildConfig/` 下也仅有 `com/keimai/crm/BuildConfig.java`（debug + release 两份）。同时 `tests/assembleDebug_rerun.log`（UTF-16）经解码确认：`:app:kspDebugKotlin` 执行、`:app:compileDebugKotlin NO-SOURCE`、`:app:hiltJavaCompileDebug NO-SOURCE`、`:app:processDebugJavaRes NO-SOURCE`、`BUILD SUCCESSFUL in 23s`、`37 actionable tasks: 37 executed`。
  **结论与精度修正**：工程师提出「APK 里项目自身字节码为 0」方向正确，但字面不精确 —— dex 中确有 6 处 `com.keimai.crm.*` 引用，且**全部是 AGP 自动生成的 `R` / `R$xml` / `BuildConfig` 三个符号**，**0 个手写/业务 Kotlin 或 Java 类**。因此严谨表述应为「0 个业务类，仅 3 个 AGP 生成桩类」；这不改变判定：BUILD SUCCESSFUL 只证明 Gradle 8.9 + AGP 8.5.2（`libs.versions.toml:3`）+ Kotlin 2.0.20（`:2`）+ KSP 2.0.20-1.0.24（`:4`）+ SDK 34 + 依赖解析链路通，不是业务代码级通过。
  **如实登记的小差异**：工程师回执写 `BUILD SUCCESSFUL in 29s / 37 tasks`，QA 归档的 `--rerun-tasks` 日志为 `23s / 37 tasks`，另一份增量日志为 `11s / 37 up-to-date`；任务数一致，耗时随运行与缓存状态变化，不构成缺陷或分歧。

### 3.5 A5 · 单测运行器真实执行

```
find apps packages -name "*.test.*"/"*.spec.*"   -> COUNT=0
find mobile/app/src 测试源                       -> COUNT=0
仓库内 vite/vitest 配置                          -> 仅 apps/admin/vite.config.ts（shared / api 无 vitest.config.*）
pnpm test                                      EXITCODE=2
# 关键 stdout：
@keimai/shared:build: src/utils/dedup.util.ts(11,34): error TS1355: ...
@keimai/shared:test: The CJS build of Vite's Node API is deprecated.
@keimai/shared:test: failed to load config from F:\works\vite.config.js
@keimai/shared:test: Error: Cannot find module 'laravel-vite-plugin'
@keimai/shared:test: Require stack: - F:\works\vite.config.js
 Failed:    @keimai/shared#build
 ERROR  run failed: command  exited (2)
```

- **0 用例，运行器无可测对象** —— 这是**缺口**，不是通过；`vitest run --passWithNoTests` 的 `--passWithNoTests` 只在配置成功加载后才生效。
- 独立的环境污染问题：`F:\works\vite.config.js`（263 B，2024-02-12）是仓库**父目录**里另一个 Laravel 项目的残留配置，内容 `import laravel from 'laravel-vite-plugin'`。shared/api 没有自己的 `vitest.config.*`，vitest 向上找到了它并加载失败。属环境 + 仓库配置双重缺口（见 §5-D5）。
- JVM 单测：`mobile/app/src` 无 test/androidTest 源，`:app:testDebugUnitTest` 亦无可测对象（本轮未执行，避免误报「通过」）。

### 3.6 A6 · 三端真实 build 的剩余部分

```
pnpm build                                  EXITCODE=2
 > turbo run build / Packages in scope: @keimai/admin, @keimai/api, @keimai/shared
 @keimai/shared:build: src/utils/dedup.util.ts(11,34): error TS1355: ...
 Tasks: 0 successful, 1 total / Failed: @keimai/shared#build

pnpm --filter @keimai/api build           EXITCODE=0
 > nest build
 -> 产物 apps/api/dist/：main.js / main.d.ts / app.module.js / app.module.d.ts / config/ / migrations/ （含 .js.map/.d.ts.map）

pnpm --filter @keimai/admin build         EXITCODE=2
 > tsc --noEmit && vite build
 ../../packages/shared/src/utils/dedup.util.ts(11,34): error TS1355: ...
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @keimai/admin@2.1.0 build
 -> apps/admin/dist 不存在

.\gradlew.bat :app:assembleRelease --console=plain   EXITCODE=1
 > Task :app:validateSigningRelease FAILED
 * What went wrong:
 Execution failed for task ':app:validateSigningRelease'.
 > Keystore file 'F:\works\CRM\mobile\app\debug.keystore' not found for signing config 'enterprise'.
 BUILD FAILED in 17s / 28 actionable tasks: 28 executed
```

- Android release 失败**如实定性**：`mobile/app/build.gradle.kts:26-34` 其实**已声明** `signingConfigs.create("enterprise")`（并非完全没有 signingConfig），但 `storeFile = file(System.getenv("KM_KEYSTORE_PATH") ?: "debug.keystore")` 回退到不存在的 `app/debug.keystore`，且 `KM_KEYSTORE_*` 4 个环境变量全未设置、仓库内 0 个 keystore/jks 文件。**缺的是签名材料，不是 signingConfig 代码**，属 T-12 之后的配置项，**非代码缺陷**。
- **协同复核（Engineer 回执 + QA 独立复验）**：工程师从源码与本机状态复核后结论一致，并补充两条证据，QA 已逐条独立复验为真：① 根 `.gitignore:19-20` 显式忽略 `*.jks` / `*.keystore`，说明签名材料**设计上就不进仓库、由 CI 注入**；② 本机存在 `C:\Users\Administrator\.android\debug.keystore`（2618 B，QA 实测），故 `validateSigningDebug` 能通过、`assembleDebug` 出包正常，而 release 走 `enterprise` 必然失败。QA 另复核：排除 `node_modules`/`build` 后仓库内 keystore 数 = 0；`mobile/gradle.properties` 恰为工程师所述的 3 行；`mobile/app/src` 的 `.kt` 数 = 0（工程师认为 `compileDebugKotlin NO-SOURCE` 属骨架阶段预期，QA 同意该判断，但已在 §3.4 明确标注「工具链级成功 ≠ 业务代码级成功」）。
- 未重复跑 `:app:assembleDebug`（按任务书要求）。
- `apps/admin/dist` 缺失还有连带影响：`docker-compose.yml:334` 把 `./apps/admin/dist` 挂给 nginx 的 `/usr/share/nginx/html`。

### 3.7 A7 · CI 绿灯可行性（静态审查）

**CI 绿灯：BLOCKED（本机无 GitLab Runner，需 GitLab Runner 或等价 CI 环境）**。以下是对 `.gitlab-ci.yml` 的静态审查：

- **自洽部分（PASS）**：`stages: lint → typecheck → unit_test → build` 完整；`ts_lint/ts_typecheck/ts_unit_test/ts_build` 分别 `pnpm lint/typecheck/test/build`，与根 `package.json` scripts 和 `turbo.json` tasks 一一对应；`default.image: node:22-alpine` 匹配 `engines.node>=22`；`corepack enable` + `packageManager: pnpm@9.12.0` 可解析；`cache.key.files: pnpm-lock.yaml` 与 `paths: .pnpm-store/` + `PNPM_STORE_DIR: ".pnpm-store"` 一致；`TZ: Asia/Shanghai` 已设；**Flutter job 已移除**（全文无 flutter）。`schema_contract_check` 用 `node -e` JSON.parse 三个 schema，合理。
- **发现的 4 项问题**：
  1. `L29/43/49/62/68` 五个 job 都用 `pnpm install --no-frozen-lockfile`。CI 应改 `--frozen-lockfile`，否则锁文件可在 CI 内漂移，绿灯不可复现。
  2. `L32-38 / 52-57 / 71-76` 的 `android_lint_placeholder` / `android_unit_test_placeholder` / `android_build_placeholder` 仍是 `echo` 占位且 `allow_failure: true`。但本轮 A4 实测 `:app:ktlintCheck`、`:app:detekt`、`test` 任务**已真实存在**，占位已过期；且 `allow_failure: true` 永远不门禁。
  3. 无 `prettier --check` 门禁（根只有 `format`=`--write`），与本轮 35 文件未格式化相互印证。
  4. 无 `docker compose config` 校验 job。本轮 A1 已证明 compose 存在 2 项**纯客户端即可发现**的缺陷，CI 完全没有覆盖这一层。
- 附加观察（非缺陷）：5 个 job 各自独立 `pnpm install`，未用 artifacts 传递 `node_modules`，效率低；`android_*` 用 `openjdk:17-jdk-slim` 且未装 Android SDK（占位 job，暂不门禁）。

### 3.8 A8 · docs 前向基线与性能门槛可行性

**第 14 项**：工作区无 `.git`，**历史无法证明**。本轮建立**从今往后**的基线：
```
python tests/verify_m1_runtime.py  -> 生成 tests/docs_baseline.sha256
  收录 docs/ 下 14 个 .md/.html/.sql（SHA256 + 字节数），如：
  1ae113e4…13255  docs/craft/产品原型-v1.html
  ec044f47…59496  docs/项目任务排期.md
python tests/verify_m1_runtime.py --verify-docs   EXITCODE=0
  -> [PASS] 基线比对：期望 14 个 / 实际 14 个，差异 0 个
负向自证（把其中 1 条 hash 改成全 0，不改 docs）：
  -> [FAIL] 基线比对：… 差异 1 个 | docs/craft/产品原型-v1.html
```
- **限定**：该基线**只能用于未来比对，不能追认历史**；因此原清单第 14 项「证明 docs 既有文档未被改动」仍判 **BLOCKED**。
- **未来比对必须用 `--verify-docs`，不要跑默认模式**（默认模式会重建基线，可能掩盖改动）。

**第 12 项（性能门槛）→ BLOCKED，客观上无法执行、不编造压测数字**。前置条件：
1. T-04 之后真实业务实现（`POST /customers/{id}/claim` 抢领、`GET /dashboard/daily` 看板、导出接口、`POST /calls/token` 等）落地；
2. 全套容器运行（MySQL 8 主从、Redis Sentinel、MinIO、api/ws/scheduler、nginx）且有真实鉴权；
3. 迁移执行完成 + 种子数据 + 构造 42203 条导出数据集；
4. 100 并发压测客户端与计时/命中率采集口径（含 Redis 锁、主从延迟、缓存快照链 T-04 的真实实现）。
当前仓库 `apps/api/src` 只有 `app.module.ts` / `main.ts` / `config/*`，无 controller/service，故无对象可压。

---

## 4. B 组逐项 BLOCKED（前置条件 + 引擎起来后的执行命令）

> 以下 6 项**本轮一律未执行**，且**绝不使用本地 MySQL 9.4 代替**（其上有 11 个其它项目业务库，红线）。所有 DB 操作必须等 Docker 引擎启动后在**容器内 MySQL 8.0** 做。

| # | 状态 | 前置条件 | 引擎起来后的执行命令（供后续轮次，本轮不跑） |
| --- | --- | --- | --- |
| 6 | BLOCKED | Docker 引擎运行；`deploy/mysql/init` 空缺已修（见 D3）；`.env` 由工程师按职责填充；容器 MySQL 8.0 healthy | `docker compose -f F:\works\CRM\docker-compose.yml up -d mysql-master mysql-replica-1 mysql-replica-2` → `docker compose ps` 待 healthy → 按 `apps/api/src/config/database.config.ts:146-149` 的 `MIGRATION_EXECUTION_ORDER`（**10 个 forward 文件**，第 11 个 `V2.1.1__rollback_v1_templates.sql` 为 rollback-only 不参与正向）逐个 `docker compose exec -T mysql-master mysql -uroot -p"$MYSQL_ROOT_PASSWORD" keimai < apps/api/src/migrations/<file>` |
| 7 | BLOCKED | 第 6 项完成 | `docker compose exec -T mysql-master mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "SHOW CREATE TABLE ...\G"` 与 `information_schema.columns/tables/statistics` 查询逐表比对 `docs/ddl/V2.1_increment.sql` |
| 8 | BLOCKED | 第 6 项完成 + 存量 V1.0 三条模板数据 + `V2.1.1__migrate_v1_templates.sql` 真实执行 | 迁移前后分别 `SELECT ... SHA2(...) FROM tpl_template WHERE ...`，逐字比对三条模板内容哈希与快照表 |
| 9 | BLOCKED | 第 6/8 项完成 + 迁移前快照 | 容器内 `CALL km_rollback_v1_templates()`（或执行 `V2.1.1__rollback_v1_templates.sql`）后重跑正向迁移，验证幂等与数据无损 |
| 10 | BLOCKED | Docker 引擎运行 + D2/D3/D4 修复 + TLS 材料注入 + `apps/admin/dist` 产出 | `docker compose up -d` → `docker compose ps`（21 服务 healthy）→ `SHOW MASTER STATUS` / `SHOW REPLICA STATUS\G` 验证 GTID 复制 → `redis-cli -p 26379 SENTINEL get-master-addr-by-name keimai-master` → kill master 观察 failover → `docker compose logs` 核对 |
| 13 | BLOCKED | 6/7/8/9/10/11 全部完成 | 汇总 M1 退出条件复核，逐项签字 |

**共同硬前置**：用户手动启动 Docker Desktop 使引擎可用；`DOCKER_HOST` 未设、当前 `desktop-linux` 指向 `npipe:////./pipe/dockerDesktopLinuxEngine` 且 `docker info` 报 `failed to connect`。本轮禁止由 QA 拉起引擎。

---

## 5. 缺陷清单（ROUTE: Engineer 的证据 · 文件 + 行号 + 期望 vs 实际）

> 按任务书约束：**只报告不代修**。以下 D1/D2/D3 为阻塞级，D4~D7 为配置/规范级。

| ID | 文件:行 | 期望 | 实际 | 分类 |
| --- | --- | --- | --- | --- |
| **D1** | `packages/shared/src/utils/dedup.util.ts:11` | `export const DEDUP_KEY_PATTERN = /^[0-9a-f]{64}$/;`（正则字面量不需要 `as const`；第 10 行字符串、第 93 行数组用 `as const` 是合法的） | `... = /^[0-9a-f]{64}$/ as const;` → `TS1355: A 'const' assertions can only be applied to ... string, number, boolean, array, or object literals`。导致 `pnpm typecheck`=2、`pnpm build`=2、`pnpm test`=2、`apps/admin` build/typecheck=2 | **真实源码缺陷（最高优先）** |
| **D2** | `docker-compose.yml:157,174,191`（sentinel command）、`:153,170,187`（environment 仅 `<<: *tz`）；`:241-242`（minio-bootstrap command）、`:236-237`（environment 仅 `<<: *tz`）。对照 `:115,128,141`（redis-master/replica 用 `${...}`）、`:206-207`（minio env 用 `${...}`） | sentinel / minio-bootstrap 应取得与其它服务一致的凭据：`${VAR:-default}` 由 compose 侧展开，或在自身 `environment:` 注入对应变量 | 用 `$${VAR:-default}`（容器侧转义），而自身 environment 只有 `TZ` → 容器内必然回落 `CHANGE_ME`。`.env` 未填时碰巧一致；生产填充 `.env` 后 Sentinel `auth-pass` ≠ master `requirepass`（failover 鉴权失败）、`mc alias set` 凭据错误（bucket 永不建立）。已用临时 `--env-file` 假值探针实证 | **真实配置缺陷** |
| **D3** | `docker-compose.yml:67`（`./deploy/mysql/init:/docker-entrypoint-initdb.d:ro`）；`apps/api/src/migrations/`（11 个 `.sql`） | `deploy/mysql/init/` 应存在且包含可执行的初始化 SQL（或明确由迁移器按 `MIGRATION_EXECUTION_ORDER` 注入） | 目录**不存在**（`deploy/mysql/` 仅有 `backup.sh`/`restore.sh`）；11 个迁移 SQL 在 `apps/api/src/migrations/`，**完全没有接入** `/docker-entrypoint-initdb.d`。运行时代挂载缺失会被 Docker 自动建成空目录，`compose up` 不会因它硬报错，但 **11 个迁移一个都不会执行，schema 为空** → 真实功能性启动阻塞（该动态行为需引擎起来后实测确认，本轮不下结论） | **真实配置/启动阻塞** |
| **D4** | `docker-compose.yml:333`；`deploy/nginx/nginx.conf:37-38` | `deploy/nginx/tls/` 存在 `server.crt` / `server.key`，或文档说明部署期注入 | 目录缺失，nginx.conf 却引用 `/etc/nginx/tls/server.crt` 与 `server.key` → nginx 加载配置即失败（证书属密钥，可能有意不入库，但仓库无占位/说明） | 配置缺口 |
| **D5** | `packages/shared/package.json:18`、`apps/api/package.json:11`（`vitest run --passWithNoTests`）；仓库缺 `vitest.config.*`（仅 `apps/admin/vite.config.ts`） | 每个包有本地 vitest 配置并限定 `root`，不向上继承外部配置 | vitest 向上加载 `F:\works\vite.config.js`（父目录其它项目的 Laravel 配置）→ `Cannot find module 'laravel-vite-plugin'`，`pnpm test`=2。外部文件属环境污染，但仓库缺本地配置使其可被污染 | 仓库配置缺口 + 环境 |
| **D6** | `.gitlab-ci.yml:29,43,49,62,68`；`:32-38,52-57,71-76` | CI 用 `--frozen-lockfile`；ktlint/detekt/test/assembleRelease 真实任务已存在应移除 echo 占位并取消 `allow_failure`；补 `prettier --check` 与 `docker compose config` 门禁 | 5 处 `--no-frozen-lockfile`；3 个占位 job 全是 echo 且 `allow_failure: true`；无 prettier 门禁（与 35 文件未格式化一致）；无 compose config 门禁（A1 已证明该层会漏掉 D2/D3） | CI 配置 |
| **D7** | `mobile/app/build.gradle.kts:26-34` | release 签名材料由 CI/运维注入（`KM_KEYSTORE_PATH` 等） | 4 个 `KM_KEYSTORE_*` 环境变量未设、`app/debug.keystore` 不存在 → `:app:validateSigningRelease` 失败。**已声明 signingConfig，缺的是材料**，属 T-12 之后配置项，**非代码缺陷、不阻塞本轮判定** | 预期配置项（非缺陷） |

**D2 的严重性补证（QA 独立复核）**：根 `.gitignore:14-16` 为 `.env` / `.env.*` + `!.env.example` —— 即**真实 `.env` 是被刻意排除出版本库、生产部署必然存在且会被填充**。因此 D2 中「`.env` 未填时两边碰巧都是 `CHANGE_ME` 所以看起来能跑」只是骨架期的假象，一旦按设计填充 `.env`，Sentinel 凭据分歧与 MinIO bootstrap 凭据分歧**必然发生**。这不是理论风险，是部署即触发的缺陷。同理 `.gitignore:19-20` 与 `:35-36`（`app/release/`、`app/debug/`）印证密钥/产物均由外部注入。

**协同复核与授权缺口（影响第 2 轮回归能否启动）**：工程师已回执确认 QA 的 D1/D2/D3 证据链，但同时说明其**本轮授权范围仅限 `F:\works\CRM\mobile` 的 Gradle wrapper 补齐与此前两处 BugFix**，禁改清单明确包含 `docker-compose.yml`、任何 `.sql`、`docs/`、`build.gradle.kts`、`app/build.gradle.kts`；`dedup.util.ts`、vitest/.gitlab-ci/prettier/deploy/nginx 缺口同样不在授权内。工程师已向主理人报备并请求指示，**未自行改动任何文件**（QA 复核：`deploy/mysql/init` 仍缺失、根 `.env` 仍不存在、keystore 数仍为 0）。→ 报告成稿时：**D1/D2/D3 尚无人获授权修复，第 2 轮回归无法启动**。

**【后续状态更新】** 报告成稿后，任务列表出现 **#11「修复 D1-D6 与 Prettier 配置并真实验证」（owner: software-engineer，in_progress）**，说明主理人已下发修复授权/排期。上述「无人获授权」的判断至此已被解除；但**修复尚未完成、本轮结论仍以此前实测为准**，第 2 轮回归须待 #11 完成后启动。

**其它登记但不判 FAIL 的观察**：
- healthcheck 覆盖仅 3/21（只有 MySQL），Redis/MinIO/API/nginx 无就绪探针；`nginx.depends_on` 用 `service_started`，`minio-bootstrap` 靠 `until mc alias set` 重试，骨架阶段可接受。
- `apps/api` typecheck 的 0 错误是空通过（未 import shared），不构成类型安全证据。
- ktlint/detekt/assembleDebug 的「成功」都建立在 0 个 Kotlin 源文件之上，属工具链级而非业务代码级。
- `packages/shared/package.json:19` 的 `clean: rimraf dist` 未在 devDependencies 声明 `rimraf`（本轮未执行 `clean`，仅登记）。

---

## 6. 计数、路由与两个必答问题

**计数**
- 14 项：**PASS=1 / FAIL=4 / BLOCKED=9 / SKIP=0**。
- A 组 8 类：全部真实执行（A7 仅静态审查，无 Runner）；A 组对应的 8 个清单项（1/2/3/4/5/11/12/14）为 **FAIL=4 / PASS=1 / BLOCKED=3**；另第 10 项（B 组）中的静态 config 部分已由 A1 真实跑通。
- 脚本动态断言 11 项：**PASS=9 / FAIL=2**（A1.8 挂载缺失、A1.9 插值分歧）；A8 前向基线 PASS 2/2；`verify_m1_runtime.py` 真实运行 `EXITCODE=1`（因动态检查有 FAIL，符合验证器语义）。
- B 组 6/7/8/9/10/13 共 6 项 + A 组 11/12/14 共 3 项 BLOCKED = 9 项；**BLOCKED 不计 FAIL、绝不计 PASS**。

**ROUTE: Engineer** —— D1（源码 TS1355）、D2（compose 插值）、D3（迁移未接入 initdb）为待修缺陷；D4/D5/D6 为配置缺口。QA 本轮未代修、未改任何源码。成稿时工程师授权不含这些文件（见 §5 协同复核），随后主理人已派发任务 **#11「修复 D1-D6 与 Prettier 配置并真实验证」**（in_progress）。**第 2 轮回归需待 #11 完成后启动**；在缺陷未修之前不做无修复的空回归（最多 2 轮，硬上限；第 2 轮若仍失败即直接列 Known Issues 并退出，不进第 3 轮）。

**① 现在能否宣告 M1 通过？ → NO**
还差：D1/D2/D3 修复；`pnpm typecheck` / `pnpm build` / `pnpm test` 全部转绿；`apps/admin/dist` 产出；0 用例缺口补齐；Android release 签名材料（T-12+）；B 组 6 项全部解除；CI 绿灯（Runner）；第 13 项 M1 退出条件汇总。

**② 能否放行 T-04？ → NO**
T-04（阈值快照链）依赖第 6 项迁移执行、第 8 项 V1.0 三模板 SHA2 比对、第 9 项回滚演练，这三项目前全 BLOCKED 于 Docker 引擎与容器内 MySQL 8.0；且 M1 自身三端 build 尚未过（D1）。**在 D1/D2/D3 修复 + 引擎起来 + B 组补跑完成之前，不得放行。**

---

## 7. 全部未验证 / BLOCKED 项与前置条件汇总

| 类别 | 项 | 前置条件 |
| --- | --- | --- |
| Docker 引擎 | 6,7,8,9,10（容器部分）,13 | 用户手动启动 Docker Desktop；`docker info` 可连；容器内 MySQL 8.0 healthy |
| 配置修复 | 6,10,13 | D2 插值修复、D3 迁移接入 initdb、D4 TLS 材料注入、`apps/admin/dist` 产出、`.env` 由工程师填充 |
| 真实 API/业务实现 | 12 | T-04 之后的 controller/service、Redis 锁、缓存快照链、导出/看板接口落地 |
| CI 环境 | 11 | GitLab Runner 或等价 CI；D6 修复后方可谈「绿灯」 |
| 历史不可追认 | 14 | 无 `.git`，**永远无法补证历史**；只能用 `docs_baseline.sha256` 做前向比对 |
| 源码修复 | 1,3,4,5 | D1 修复 + 补 vitest 配置/用例 + `prettier --check` 门禁 + Android 签名材料 |

---

## 8. 本轮交付物（均位于 `tests/`，未改动任何源码/配置/docs）

1. `tests/verify_m1_runtime.py` —— Python 3.13 标准库，可重复运行。承载 A1 compose config 断言（9 项，含 `%TEMP%` 假值 `--env-file` 探针）、A8 哈希基线生成/校验/负向自证、14 项状态清单；`--verify-docs` / `--items` / `--json` 三种模式；有 FAIL 时退出 1。
2. `tests/docs_baseline.sha256` —— docs/ 下 14 个 `.md`/`.html`/`.sql` 的 SHA256 + 字节数前向基线（含「不能追认历史」声明）。
3. `tests/M1_runtime_verification_report.md` —— 本报告。

> 复跑命令：`python tests/verify_m1_runtime.py`（重建 A1 断言与基线） / `python tests/verify_m1_runtime.py --verify-docs`（**未来比对请用这个**）。

---
---

# 第 2 轮回归（最终轮 · SOP 2 轮硬上限，不再进第 3 轮）

> 本章为第 2 轮结果，§0–§8 保留为**第 1 轮快照**，不回改、不追认。
> 启动依据：主理人 2026-11-15 显式下发 `--authorize` + `--fix-evidence tests/M1_fix_evidence.md`；
> 双门禁（`--authorize` 摘要 + 证据文件真实存在）满足后执行 `--round2 --execute`。

## 9.1 启动参数与最终计数

| 项 | 值 |
| --- | --- |
| `--authorize` | 「M1 第 2 轮回归启动授权｜主理人 2026-11-15｜依据 #11 交付 IS_PASS + V1–V5 全绿 + V6 4 FAIL 逐条定位 + 主理人独立复核前 6 条一致｜最后一轮，不再进第 3 轮」 |
| `--fix-evidence` | `F:\works\CRM\tests\M1_fix_evidence.md`（11211 B，真实存在） |
| 首跑（QA 资产修复前） | `EXITCODE=1`，`PASS=49 FAIL=2 INFO=8`，耗时 134s |
| **最终跑（QA 资产自修后）** | **`EXITCODE=0`，`PASS=50 FAIL=0 BLOCKED=0 SKIP=0 INFO=10`，耗时 127s** |
| 独立命令 | `verify_m1.py --no-report` = 0 / `verify_android_build.py` = 0 / `--verify-docs` = 0 / `prettier --check`(CI 口径) = 0 / `test_26` 单跑 = 0 / `assembleDebug --rerun-tasks` = 0 |

## 9.2 先做 ROUTE: QA 自修（验证器资产缺陷，不计入源码 FAIL）

主理人授权范围「仅可修 `tests/**` 下 QA 自己的验证资产」。本轮首跑的 2 个 FAIL 与 Step 1 的 4 个 FAIL **全部定位为 QA 验证器资产缺陷**，已逐条自修并实测复跑，**未改任何源码 / 构建配置 / compose / SQL / docs**。

### 9.2.1 `tests/verify_m1.py`（第一批 101 项静态契约验证器）

| 缺陷 | 根因 | 修法 | 实测结果 |
| --- | --- | --- | --- |
| 真实工作区卡死 | `new_files()` 用 `ROOT.rglob("*")` 不剪枝，遍历 `node_modules/` / `dist/` / `mobile/.gradle/`，且 `read()` 严格 UTF-8 读二进制 `gradle-wrapper.jar` | 改 `os.walk` + `dirnames[:]` 剪枝，新增 `SCAN_SKIP_DIRS/FILES/SUFFIXES`（排除 node_modules、dist、build、coverage、`.gradle`、`.idea`、`.kotlin`、`.turbo`、`.pnpm-store`、`__pycache__`、`.git`、`pnpm-lock.yaml`、`*.jar`/图片/压缩包等） | **8m32s / 786 MB / 零输出 → 6s**；`new_files()` 96 个文件 / 0.011s；`pnpm-lock.yaml` 与 `.jar` 已排除 |
| `C1.1` 基线陈旧 | 硬编码 `len(files) == 84`，而 #4/#5/#11 已授权新增文件 | 改为动态 `BASELINE_MIN_NEW_FILES = 84` 且 `len(files) >= 84`，保留「全部非空」与「83 非 docs + 1 SQL」构成约束；`test_01` 镜像同步改 `assertGreaterEqual` | `[C1] PASS= 6 FAIL= 0` |
| `C13.1/C13.2` + `test_26` 假 FAIL | `subprocess.run(["bash","-n",...])` 裸名被沙箱解析/拦截到 `wsl.exe`（黑名单），stderr 全 `?????`、exit=1；**直接 shell `bash -n` 两脚本实测 EXIT 0** | 新增 `shell_bin()`，`shutil.which("sh"/"bash")` 解析**绝对路径**后调用（实测 4 个候选路径 `bash -n` 均 rc=0）；断言仍是 `-n` 语法检查，**未放宽**（不重试、不绕过 wsl.exe） | `[C13] PASS= 5 FAIL= 0` |

**`python tests/verify_m1.py --no-report` 真实工作区实跑**：`TOTAL=101 PASS=101 FAIL=0 SKIP=0`、`unittest: run=28 failures=0 errors=0 ok=True`、`external unittest -v: returncode=0 ok=True`、`FINAL ROUTE: NoOne`。独立 `python -m unittest tests.test_m1_contracts.M1ContractTests.test_26_bash_syntax_and_android_config -v` → `OK`。
**`C13.3`（tailwind 保留 `preflight: false`）与 `test_26` 系实跑独立确认，未采信证据 §1.5 的推断。**
历史成稿 `tests/M1_verification_report.md`（27092 B, 11-12 21:23）**未被覆盖**（全程 `--no-report`）。

### 9.2.2 `tests/verify_android_build.py`（Android 静态契约校验器）

- **FAIL 根因**：`--- [2] Protected files not touched ---` 以 Android BugFix 参照 mtime（13:36:23）做取证，#11 已获授权修改 `docker-compose.yml`、新增 `deploy/mysql/init/01_keimai_migrations.sql`，二者 mtime 必然更晚 → 2 个假 FAIL。属**后续已授权任务**而非 Android BugFix 越界。
- **修法**：新增 `POST_BUGFIX_AUTHORIZED` 显式白名单（仅这 2 个路径），`late` 只保留未授权文件；`mobile/**`、`docs/**` 的原始保护断言**一字未放宽**，并把已授权变更打印在 evidence 里。
- **实测**：`SUMMARY: total=51 PASS=50 FAIL=0 SKIP=1`（SKIP 为「非 git 仓库无法 diff」，第 1 轮既有，如实保留）；`untouched: *.sql` / `docker-compose.yml` 均 PASS，`newer_or_equal(未授权)=[]`。

### 9.2.3 `tests/verify_m1_runtime.py`（本轮回归器自身 4 处 BUG）

| # | 症状 | 根因 | 修法 |
| --- | --- | --- | --- |
| 1 | `pnpm` / `.bin` 调用在 Python subprocess 抛 WinError 2 / 193 | Windows 下裸名 `pnpm` 是 `.CMD`、`.bin` 下是无扩展名 sh 脚本 | 新增 `win_bin()` 显式解析 `pnpm.CMD` / `prettier.CMD` / `eslint.CMD` 绝对路径（7 处调用） |
| 2 | `R2.5:cases` 报「可执行测试用例 **759** 个」→ 假绿 | `rglob("*.test.*")` 把 `apps/*/node_modules/` 第三方包测试文件算进本仓库 | 排除 `node_modules/dist/build/.turbo/coverage` → **0 个**，改判 **INFO「0 用例缺口」**（不许 passWithNoTests 伪装通过） |
| 3 | `R2.1g` 报 `preflight:false=False`（与实际相反） | f-string 内正则被二次转义成 `\\s` | 改单转义 `r'preflight\s*:\s*false'`，实测 `True` |
| 4 | `R2.3:no-command-literal` 假 FAIL（5 处命中） | QA 自造过宽判据：`redis-master`/`replica-1/2` 自第 1 轮起用 compose 侧 `${...}`（compose:115/128/141），从未属于 D2 范围 | 收敛为「**D2 新修的 4 个服务** command 不得出现字面值」；5 处基线字面值另立 `R2.3:baseline-literals` **INFO 诚实登记**，不隐藏、不判 FAIL |

> 说明：第 4 项不是「改考卷迁就答卷」——探针实测 3 个 sentinel + minio-bootstrap 的 command `has_literal=False / has_dollar_ref=True`，D2 目标服务确实零字面值；基线 5 处已单列登记，见 §9.6 Known Issues。

## 9.3 R2.0–R2.8 全量执行结果（最终跑，50 PASS / 0 FAIL / 10 INFO）

| 组 | 结果 | 关键证据 |
| --- | --- | --- |
| **R2.0 证据门禁** | PASS + 3 INFO | 4 项硬门禁齐全（IS_PASS / verify_m1.py / C13.3 / test_26）；D9 越界追加项披露存在；D8 一致性「未声称改 tailwind」；`evidence-count` INFO「0 条 EXITCODE 行（<7）需主理人复核」，不硬 BLOCKED |
| **R2.1 D1 + D8** | 7 PASS + 1 INFO | `dedup.util.ts` L10 `'|' as const` 保留、L11 已去 `as const`；`pnpm typecheck`=0（4 tasks）、`pnpm build`=0（3 tasks）、`--filter @keimai/admin build`=0（dist JS 564.92 kB）、`apps/admin/dist/index.html` 存在；admin build 无 `module is not defined` / PostCSS 报错；`R2.1g` INFO 留痕 postcss=ESM / tailwind=CJS / `preflight:false=True` |
| **R2.2 空通过 + D9** | 3 PASS + 1 INFO | `apps/api/src` 的 `@keimai/shared` import **0 处**（阶段特征 INFO，不计 PASS、不判 Engineer）；`index.browser.ts` 不 re-export dedup/canonical、无 `node:crypto`；`apps/admin/dist/assets/*.js` **1 个文件、node:crypto 命中 0** |
| **R2.3 D2 插值** | 9 PASS + 2 INFO | `config --quiet/--services/--format json` 全 0；假值探针下 `REDIS_PASSWORD` 4 处、`REDIS_MASTER_NAME` 3 处、`MINIO_ACCESS_KEY` 3 处、`MINIO_SECRET_KEY` 3 处展开值**完全一致且等于探针值**（值已脱敏）；`$${...}` 保留、`<<: *tz` 的 TZ 未丢失；完整 config 输出命中 17 处字面值（command=5 / environment=12，字段位置已列、脱敏） |
| **R2.4 D3 保序** | 9 PASS + 1 INFO | `deploy/mysql/init` 存在、顶层 `.sql` 恰 1 个；`database.config.ts` 解出 10 个 forward；入口 `SOURCE` 恰 10 条、**顺序与 `MIGRATION_EXECUTION_ORDER` 完全一致**、rollback 排除（仅注释提及）、原目录保留 rollback 供 B 组单独 CALL；mysql-master 新增 `apps/api/src/migrations -> /docker-entrypoint-initdb.d/migrations` 只读挂载；`deploy/README.md` 写明「数据卷为空才执行」+ `docker compose down -v` |
| **R2.5 D4/D5/D6 + 门禁** | 9 PASS + 1 INFO | `deploy/nginx/tls/` 占位存在、仓库内真实私钥/keystore **0 个**；`pnpm test`=0 且不再误载 `F:\works\vite.config.js`；**0 用例 INFO 单列**；CI 四项静态校验全 PASS（`--frozen-lockfile` / 占位 job 已换真实命令 / `prettier --check` 门禁 / `docker compose config` 门禁）；`prettier --check`=0、`eslint` 三包=0/0/0 |
| **R2.6 全量回归** | 6 PASS | `verify_m1.py --no-report`=0（101/0/0）、`[C13] FAIL=0` 且 FAILURES 段无 C13.3、unittest/external 均 ok=True、**无新 FAIL**（`fail-triage` 无需 triage）、`test_26` 单跑=0、`verify_android_build.py`=0、`--verify-docs`=0（docs 前向基线 14/14 一致） |
| **R2.7 Android 真跑** | 2 PASS + 2 INFO | `gradlew --version` = Gradle 8.9 / JVM 22；`:app:assembleDebug --console=plain --rerun-tasks` **EXITCODE=0、`37 actionable tasks: 37 executed`**、`compileDebugKotlin NO-SOURCE`、APK `12011868 B`（与冻结基线一致）、BUILD SUCCESSFUL in 41s；静态校验器并存；**未跑 assembleRelease**（D7） |
| **R2.8 口径** | INFO | 「A 组修复通过 ≠ M1 通过」、两个 NO、B 组 6 项 BLOCKED 不计 FAIL 也绝不计 PASS |

## 9.4 证据 §3 三条口径的独立复核（未采信推断）

1. **Prettier 按 CI 口径判 PASS**：`pnpm exec prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"`（`.gitlab-ci.yml:33`）→ **EXITCODE=0**，`All matched files use Prettier code style!`。对照 `pnpm exec prettier --check .` → EXITCODE=1、报 70 文件（含 `tests/*.md`、`docs/*.md`、`pnpm-lock.yaml`、`README.md`）——**命令口径差异，不是缺陷，未判 FAIL**。仓库确无 `.prettierignore`，已登记为非阻塞改进项。
2. **C13.3 / test_26 实跑确认**：`verify_m1.py` 输出 `[C13] PASS=5 FAIL=0`、`FAILURES: none`、`TOTAL=101 PASS=101 FAIL=0 SKIP=0`；`test_26` 独立 `-v` 实跑 `OK`。证据 §1.5 的两段推断**未被采信**，以实跑为准。
3. **D8/D9 只验结果**：`R2.1g` 保持 INFO，未判实现方式；`R2.1e/R2.1f/R2.2c/R2.2d` 全 PASS；`tailwind.config.js` 保持 CJS `module.exports`、`preflight: false` 保留，与主理人裁决一致。

## 9.5 14 项逐项状态表（第 2 轮 · 最终）

> §2 为第 1 轮快照；本表为更新后的最终状态。**BLOCKED 不计 FAIL，也绝不计 PASS。**

| # | 原清单原文 | 第 1 轮 | **第 2 轮** | 真实命令与 EXITCODE | 证据 / BLOCKED 原因 |
| --- | --- | --- | --- | --- | --- |
| 1 | 三端真实 build（pnpm build / NestJS / Vite / Gradle assembleRelease） | FAIL | **PASS（附边界）** | `pnpm build`=0（3 tasks）、`--filter @keimai/admin build`=0、`assembleDebug --rerun-tasks`=0 / 37 executed | `apps/api/dist`、`apps/admin/dist/index.html`+assets 真实产出；APK 12,011,868 B。**⚠ `assembleRelease` 仍未验证**（D7 签名材料，T-12+ 配置项、非代码缺陷），列入 §9.7 未验证清单，本项 PASS 不覆盖该子项 |
| 2 | pnpm install 与依赖解析 | PASS | **PASS** | `pnpm install`=0 / `pnpm install --frozen-lockfile`=0 | 第 1 轮已验；本轮 `pnpm build/test/typecheck` 全部成功，依赖树持续可用 |
| 3 | TypeScript 类型检查 tsc / pnpm typecheck | FAIL | **PASS（附 INFO）** | `pnpm typecheck`=0（4/4 tasks） | D1 修复（L11 去 `as const`）；**`apps/api/src` 0 处 import shared，typecheck 全绿含空通过水分** → INFO 单列、不计该子项 PASS、不判 Engineer |
| 4 | ESLint / Prettier / ktlint / detekt 静态检查 | FAIL | **PASS（附边界）** | `eslint` 三包=0/0/0、`prettier --check`(CI 口径)=0、`verify_android_build.py`=0 | 第 1 轮 35 文件未格式化已修复。**⚠ ktlint/detekt 仍 0 个 `.kt` 源、属空跑**，本轮未重跑，无 Android 代码级覆盖 → 列入 Known Issues，不构成通过证据 |
| 5 | Vitest / Jest / JVM 单元测试真实执行 | FAIL | **FAIL（缺口 / Known Issue）** | `pnpm test`=0（4/4 tasks） | 运行器不再失败，但 **0 用例 + `--passWithNoTests`**；`R2.5:cases` INFO 单列、**不许 EXITCODE=0 伪装成测试通过**、不计 PASS。属阶段特征，**非源码缺陷、不路由 Engineer**，列 Known Issues 收口 |
| 6 | MySQL 8 上真实执行 11 个迁移脚本与种子写入 | BLOCKED | **BLOCKED** | 未执行（禁止） | 需 Docker 引擎 + 容器内 MySQL 8.0；D3 目前**仅静态保序证据**（10 SOURCE 顺序正确），无容器运行时实证；严禁本地 MySQL 9.4 代跑 |
| 7 | staging DDL 评审（SHOW CREATE TABLE / information_schema 实测） | BLOCKED | **BLOCKED** | 未执行（禁止） | 依赖第 6 项 |
| 8 | V1.0 三条模板迁移前后 SHA2 逐字比对 | BLOCKED | **BLOCKED** | 未执行（禁止） | 需容器内 MySQL 8.0 + 存量 V1.0 数据 |
| 9 | 回滚演练（km_rollback_v1_templates 真实 CALL + 重跑迁移） | BLOCKED | **BLOCKED** | 未执行（禁止） | 依赖第 6/8 项；rollback 脚本已确认保留在原目录，仅静态 |
| 10 | docker compose config / 容器真实启动 / 主从复制与 Sentinel failover | BLOCKED | **BLOCKED（静态部分 PASS）** | `config --quiet/--services/--format json` 全 0；假值 `--env-file` 探针=0 | 静态 config 与 D2 凭据一致性全部 PASS；**容器启动 / GTID 复制 / Sentinel failover 需 Docker 引擎** |
| 11 | CI 流水线绿灯（.gitlab-ci.yml 仅做静态文本检查） | BLOCKED | **BLOCKED** | `verify_android_build.py`=0；CI 四项静态校验全 PASS | 静态审查（frozen-lockfile / 真实命令 / prettier 门禁 / compose config 门禁）全绿，但**无 GitLab Runner**，Android job 还需 runner 带 Android SDK；绿灯不可实测 |
| 12 | 100 并发抢领 / 看板 ≤60s / 导出 42203 命中率 | BLOCKED | **BLOCKED** | 未执行（不可测） | 需 T-04 之后真实 API/业务实现 + 全套容器 + 种子/压测数据；**未编造任何压测数字** |
| 13 | M1 退出条件中依赖真实环境的部分 | BLOCKED | **BLOCKED** | 未执行（禁止） | 汇总项，依赖 6/7/8/9/10/11 全部完成 |
| 14 | docs/ 既有文档「未被改动」 | BLOCKED | **BLOCKED（前向基线 PASS）** | `verify_m1_runtime.py --verify-docs`=0 | 前向基线 **14/14 一致**（A8 首次发挥价值）；但工作区无 `.git`，**历史永远无法追认** |

**计数：PASS=4（1/2/3/4，均附边界）/ FAIL=1（5，缺口非缺陷）/ BLOCKED=9 / SKIP=0，合计 14。**
第 2 轮动态检查：**PASS=50 / FAIL=0 / BLOCKED=0 / SKIP=0 / INFO=10**，`--round2 --execute` EXITCODE=0。

## 9.6 Known Issues（本轮仍有失败/缺口，按 SOP 直接收口，不进第 3 轮）

1. **第 5 项 0 用例缺口**：`pnpm test` EXIT 0 但 `No test files found`，三包 0 用例；`--passWithNoTests` 仍在。非源码缺陷、阶段特征，不计 PASS、不路由 Engineer。
2. **`apps/api` typecheck 空通过**：0 处 `@keimai/shared` import，T-01/T-02 仅骨架，业务模块 T-04 后写。INFO 单列。
3. **ktlint/detekt 0 源空跑**：`mobile/app/src` 无 `.kt` 源，本轮未重跑，无 Android 代码级静态检查覆盖。
4. **`assembleRelease` 签名材料（D7）**：`.gitignore:19-20` 忽略 `*.jks/*.keystore`，`KM_KEYSTORE_*` 未注入；T-12+ 配置项、非代码缺陷，本轮按指令未重跑。
5. **基线 compose 凭据字面值 5 处**：`redis-master`/`replica-1`/`replica-2` 的 command 仍为 compose 侧 `${REDIS_PASSWORD}`，假值探针实测字面值落在 `services.redis-master.command[2]`、`redis-replica-1.command[5]/[7]`、`redis-replica-2.command[5]/[7]`。第 1 轮既有、非 D2 引入、不在 #11 授权范围，**同类暴露面**；如需收敛须另开授权，本轮不判 FAIL、不判 Engineer。
6. **证据条数 INFO**：`M1_fix_evidence.md` 中带 `EXITCODE=<n>` 格式的验证条目 0 条（<7；证据用表格 `| **0** |` 记载），按主理人裁决记 INFO「需主理人复核」，不硬 BLOCKED、不据此给 NoOne。
7. **`.prettierignore` 缺失**：`prettier --check .` 会扫到 `tests/`、`docs/` 报 70 文件；CI 口径命令不受影响。非阻塞改进项。
8. **D3 无容器运行时实证**：仅静态保序 + compose 挂载校验；`docker-entrypoint-initdb.d` 是否真按序执行，须引擎起来且 `docker compose down -v` 清卷后验证。
9. **docs 历史不可追认**：工作区无 `.git`，只能前向比对。

## 9.7 未验证 / BLOCKED 项与前置条件（如实列出）

| 类别 | 项 | 前置条件 |
| --- | --- | --- |
| Docker 引擎 | 6,7,8,9,10（容器部分）,13 | 用户手动启动 Docker Desktop；`docker info` 可连；容器内 MySQL 8.0 healthy；注入真实 `.env` 与 TLS 证书；`docker compose down -v` 清卷 |
| CI 环境 | 11 | GitLab Runner（Android job 还需带 Android SDK） |
| 真实 API / 业务实现 | 12 | T-04 之后的抢领 / 看板 / 导出接口 + 全套容器 + 压测数据 |
| 测试覆盖 | 5、ktlint/detekt | T-04 之后业务代码落地、补真实测试用例与 Kotlin 源 |
| Android release | D7 / `assembleRelease` | `KM_KEYSTORE_*` 注入签名材料（T-12+） |
| 历史证据 | 14 | 无 `.git`，永远无法补证 |
| 真机 / 性能 | — | 真机设备、压测客户端、100 并发数据集 |

## 9.8 智能路由判定

**ROUTE: NoOne**（第 2 轮最终）

- 源码 / 配置层面：**0 个缺陷**。R2.1 D1、R2.3 D2、R2.4 D3、R2.5 D4/D5/D6、D8/D9 全部实证通过；首跑的 2 个 FAIL 与 Step 1 的 4 个 FAIL 逐条定位为 **QA 验证器资产自身缺陷**，已按主理人授权在 `tests/**` 内自修并全量复跑通过（§9.2），符合「测试代码有 bug → QA 自行修」。
- 非源码缺陷的 Known Issues 按 SOP **直接列清单收口**，不进第 3 轮。
- 第 1 轮的 `ROUTE: Engineer` 已由 #11 修复并回归验证完毕，本轮不再路由工程师。

## 9.9 两个必答结论

> ### **A 组修复通过 ≠ M1 通过。**

- **① 现在能否宣告 M1 通过？ → NO。**
  即便 A 组 50 项动态检查全绿，14 项中仍有 **1 项 FAIL（0 用例缺口）+ 9 项 BLOCKED**；第 13 项「M1 退出条件汇总」仍 BLOCKED。B 组 6 项仍需用户启动 Docker Desktop 引擎、注入 `.env` 与 TLS 证书、`docker compose down -v` 清卷后补跑迁移 / staging DDL / V1.0 三模板 SHA2 比对 / 回滚演练 / 主从复制与 Sentinel failover / CI 绿灯 / 性能门槛。A 组转绿**只代表构建工具链可用**。
- **② 能否放行 T-04（阈值快照链）？ → NO。**
  T-04 依赖第 6/8/9 项（迁移执行、V1.0 三模板 SHA2 逐字比对、`km_rollback_v1_templates` 回滚演练）全部 BLOCKED 于 Docker 引擎与容器内 MySQL 8.0；且真实 API / 业务实现尚未落地。

## 9.10 第 2 轮交付物与红线遵守

- 新增 / 修改（**仅 `tests/**` 下 QA 自己的验证资产**）：
  1. `tests/verify_m1.py` —— 扫描器剪枝 + C1.1 动态基线 + `shell_bin()`；真实工作区 101/0/0，6s 跑完。
  2. `tests/verify_android_build.py` —— `POST_BUGFIX_AUTHORIZED` 显式白名单；50 PASS / 0 FAIL / 1 SKIP。
  3. `tests/verify_m1_runtime.py` —— `win_bin()`、R2.5 用例计数净化、R2.1g 正则、R2.3 判据收敛；`--round2 --execute` 50/0/10。
  4. `tests/M1_runtime_verification_report.md` —— 本章（§9）。
- **未改动**：任何源码、构建配置、`docker-compose.yml`、11 个迁移 SQL、`docs/**`、根 `.env`、密钥材料；`tests/M1_verification_report.md`（第一批 101/101 成稿）用 `--no-report` 保护、未覆盖；`tests/docs_baseline.sha256` 未重建（仅校验 14/14）。
- **红线**：未连本地 MySQL 9.4（11 个业务库零写操作）；未启动 Docker / 未跑任何 daemon 命令；未用 git / `New-Object -ComObject` / `wsl.exe`；**未以任何方式重试或绕过 wsl.exe 黑名单**；未跑 `assembleRelease`；未催办引擎；所有消息只回传主理人。
- **轮次**：第 2 轮为 SOP 硬上限最后一轮，已收口，不再进第 3 轮。

---

## 9.11 补充裁决对照（§3.5 分层裁决 · 时序差更正）

> 主理人下发的启动消息与本报告 §9.1–§9.10 存在**时序差**：第 2 轮已按上一条授权执行完毕，
> 但随后到达的启动消息附带了 **`M1_fix_evidence.md` v2 的 §3.5「R2.6 四 FAIL 分层裁决」**，
> 其中 **C13.1/C13.2 的处理口径与 §9.2.1 的做法冲突**。按「后发裁决优先」执行本轮对照更正，
> **不进第 3 轮**（仍属第 2 轮内的裁决对齐）。证据文件由 11211 B（15:13）更新为 **17203 B（15:19，v2）**。

### 9.11.1 冲突点（如实登记，不掩饰）

| 项 | 上一条授权口径 | 新 §3.5 裁决 | 本轮处置 |
| --- | --- | --- | --- |
| `verify_m1.py` 目标 | 「101 项 / 0 FAIL / 0 SKIP」 | C13.1/C13.2 ⛔ **BLOCKED（环境限制）**：不修断言、不重试、不以任何方式绕过 `wsl.exe` 黑名单、不判源码缺陷 | **撤销 §9.2.1 的 `shell_bin()` 绝对路径修复**，三处调用恢复裸名 `["bash","-n",...]`，`import shutil` 一并移除 |
| R2.6 判定 | `vm.rc == 0` | 「**无新增源码缺陷类 FAIL**」即 PASS；BLOCKED/环境项 **INFO 单列，不计 PASS 也不计 FAIL**；`vm.rc == 0` 不再作唯一判据 | 新增 `R2.6:layered-verdict`，解析 FAILURES 段为 **cid/loc/expected/actual** 并分层裁决 |
| 正式计数来源 | 真实工作区直跑 | 同上；**不得退回纯源码快照「洗绿」** | 全程真实工作区直跑，**未使用任何快照** |

> 撤销理由：`shell_bin()` 虽未直接调用 `wsl.exe`、断言语义也未放宽，但本质上是「换一个 shell 让被拦的检查通过」，
> 与 §3.5「不以任何方式绕过 `wsl.exe` 黑名单」的精神不符。QA 不自行扩大授权边界，故主动回滚。

### 9.11.2 §3.5 四 cid 逐条裁决对照

| cid | §3.5 裁决 | 本轮实施 | 实测证据 |
| --- | --- | --- | --- |
| **C1.1**（84→97） | ✅ 授权修，改动态 `≥ BASELINE_ORIGINAL(84)`，**不得硬编码 97**；保留 84 常量可追溯、报告逐文件列出新增项 | `BASELINE_MIN_NEW_FILES = 84`，判据 `len(files) >= 84`；`test_01` 同步改 `assertGreaterEqual`；**未硬编码 97** | `new_files()` 实测 96 个、0.011s；`[C1] PASS=6 FAIL=0` |
| **C12.2**（`pnpm-lock.yaml` 命中 `d3-timer`） | ✅ 随扫描排除规则自然消除，**不单独改断言** | `SCAN_SKIP_FILES = {"pnpm-lock.yaml"}`；C12.2 断言源码一字未动 | `[C12] PASS=15 FAIL=0` |
| **C13.1 / C13.2** | ⛔ **BLOCKED（环境限制）** | 三处调用恢复裸名 `bash`；C13.1/C13.2 断言**未修改**；R2.6 按 BLOCKED 登记，不计 PASS 也不计 FAIL | 真实工作区 `TOTAL=101 PASS=99 FAIL=2`；FAILURES 段逐条给出 cid/loc/expected/actual；**直接 shell `bash -n` 两脚本均 EXIT 0，仅作佐证登记** |
| **C2.6 / C2.7** | ✅ 工程师用两处 `// prettier-ignore` 修回，QA 独立复验 | `R2.6:C2.6-C2.7` 独立解析 `[C2]` 类别 | `[C2] FAIL=0=True` → PASS；自引入自修复如实登记 |

**C1.1 逐文件新增项（96 − 84 = 12，全部真实存在）**：
`mobile/gradlew`、`mobile/gradlew.bat`、`mobile/gradle/wrapper/gradle-wrapper.properties`、
`mobile/gradle/wrapper/gradle-wrapper.jar`、`mobile/gradle.properties`（#4/#5 wrapper 补齐）；
`.prettierrc`、`packages/shared/vitest.config.ts`、`apps/api/vitest.config.ts`、
`deploy/mysql/init/01_keimai_migrations.sql`、`deploy/nginx/tls/.gitkeep`、
`deploy/nginx/tls/README.md`、`packages/shared/src/index.browser.ts`（#11 / D9 新增 7 个）。

### 9.11.3 主理人指定「不得采信推断」的两条独立复核

1. **`test_26`**：证据 §1.5 只写「前置条件成立、整体状态未单独证实」，**不是 PASS**。本轮独立实跑
   `python -m unittest -v tests.test_m1_contracts.M1ContractTests.test_26_bash_syntax_and_android_config`
   → `EXITCODE=1`，`AssertionError: 1 != 0 : deploy/mysql/backup.sh: ?????`（内含 `bash -n` 子进程被沙箱拦截）。
   按 §3.5 判 **BLOCKED（环境限制）**，**不算源码缺陷、不冒充通过**。
   `unittest -v` 全量 `run=28 failures=2`，失败项为 `test_26_bash_syntax_and_android_config` 与
   `test_28_full_suite_has_no_failure`（后者是「全量无 FAIL」汇总的级联），二者均登记为
   `R2.6:unittest-cascade` **BLOCKED**，**非级联新失败 = []**。
2. **`C13.3`**：独立实跑 `tailwind.config.js` 保留 `preflight: false` = **True**，且 FAILURES 段不含 C13.3 → **PASS**。
   `[C13]` 类别的 2 个 FAIL 仅来自两个环境阻断 cid，不代表 C13.3 失败。
3. **`CboynF completed with exit code 0` 后台通知**：按指令**未采信**为 V6 通过，仅在 `rep.notes` 登记为
   「shell wrapper 正常结束，不构成验证通过」。

### 9.11.4 更正后的第 2 轮正式计数（真实工作区，v2 证据）

```
--round2 --execute --authorize <主理人摘要> --fix-evidence tests/M1_fix_evidence.md
EXITCODE=0   耗时 135s
第 2 轮计数: PASS=49 FAIL=0 BLOCKED=4 SKIP=0 INFO=10
```

- **4 个 BLOCKED**：`R2.6:BLOCKED-C13.1`、`R2.6:BLOCKED-C13.2`、`R2.6:unittest-cascade`、`R2.6:test_26` —— 全部为 `wsl.exe` 黑名单环境级联，**不计 PASS 也不计 FAIL、不判源码缺陷**。
- **R2.6 分层裁决 PASS**：真实工作区 `verify_m1.py --no-report EXITCODE=1`，FAIL 总数 2，环境 BLOCKED=`['C13.1','C13.2']`，**新增源码缺陷类 FAIL = []**。`vm.rc` 已不作唯一判据。
- `R2.6:C13.3` PASS、`R2.6:C2.6-C2.7` PASS、`R2.6:unittest` PASS（非级联新失败为空）、`R2.6:verify_android` = 0、`R2.6:docs_baseline` = 0（docs 前向基线 14/14 一致）。
- **其余 R2.0–R2.5、R2.7、R2.8 结果与 §9.3 完全一致**，未因撤销 `shell_bin()` 而变化；`R2.2d` 保持 PASS/FAIL 未降 INFO（D9 产物 `node:crypto` 命中 0，残留即 `ROUTE: Engineer`）。
- `prettier --check`（CI 口径）= 0；`eslint` 三包 = 0；`assembleDebug --rerun-tasks` = 0 / 37 executed / APK 12,011,868 B。

### 9.11.5 结论不变（更正仅影响内部计数，不影响交付结论）

- **ROUTE: NoOne** —— 无新增源码缺陷类 FAIL；4 个 BLOCKED 全是环境限制，按 §3.5 不路由工程师。
- **14 项状态表不变**：`PASS=4 / FAIL=1（0 用例缺口）/ BLOCKED=9 / SKIP=0`。
- **Known Issues（§9.6）不变**，另补 1 条：C13.1/C13.2 + test_26 + unittest 级联项因 `wsl.exe` 黑名单 **BLOCKED**，需解除沙箱黑名单或在具备原生 bash 的 CI 环境补跑；直接 shell 已佐证两脚本语法 EXIT 0。
- **① M1 通过 = NO　② 放行 T-04 = NO**；**A 组修复通过 ≠ M1 通过** —— 三条结论均不变。
- 第 2 轮仍为 SOP 硬上限最后一轮，**已收口，不进第 3 轮**。

### 9.11.6 本轮对照涉及的文件（仅 `tests/**` QA 资产）

`tests/verify_m1.py`（撤销 `shell_bin()` 与 `import shutil`，三处恢复裸名 `bash`；保留扫描剪枝与 C1.1 动态基线）、
`tests/verify_m1_runtime.py`（新增 `ENV_BLOCKED_CIDS` / `CASCADE_UT_TESTS` / `_parse_failures()` 与分层 R2.6；修正 D8 note 中 `test_26` 的过时引用）、
`tests/M1_runtime_verification_report.md`（本章）。
证据文件 `tests/M1_fix_evidence.md`（v2）由主理人维护，QA 未修改。
**未改任何源码、构建配置、compose、SQL、docs、根 `.env`、密钥**；第一批历史成稿 `tests/M1_verification_report.md` 仍用 `--no-report` 保护、未覆盖；`tests/docs_baseline.sha256` 未重建。
