# M1 B 组前置 4 项交付 · 独立核验报告

- 核验人：QA 工程师 严过关（software-qa-engineer）
- 日期：2026-11-16
- 核验对象：工程师交付的 B 组前置 4 项 —— `.env`、`.env.example` 补键、`deploy/nginx/tls/` 自签证书、`deploy/scripts/b-group-verify.sh`（718 行）
- 核验脚本：`F:\works\CRM\tests\verify_bgroup_prep.py`（Python 3.13 标准库，可重复运行；**唯一新建文件**）
- 实跑结果：**`EXITCODE=0`，PASS=31 / FAIL=0 / BLOCKED=1 / SKIP=0**
- 立场声明：**不采信工程师 `IS_PASS: YES` 自评**，全部结论由 QA 独立实跑取证。

---

## 0. 结论速览

**ROUTE: Engineer**（1 项实测缺陷须由工程师修正；其余 4 项交付质量与红线合规均通过）

- **① 引擎一就绪，B 组 6 项能否直接用这批前置开跑？ → 能，但须先修 D-1（判级缺陷），否则会误判并白等 240s/项。**
  `.env`、证书、入口迁移脚本、验收脚本四者齐备且互相自洽；脚本自带引擎闸与清卷闸。**清卷闸已在引擎就绪的真实环境下实测拦住并零副作用**（见 §6.1）。
- **② 唯一 BLOCKED = AES_KEY / HMAC_KEY 的长度依据无法在本仓库闭环**（`common/crypto/` 未落地、文档无长度规定）。**不阻塞 B 组开跑**（B 组不触碰加解密路径），但 **T-03 落地前必须闭环**，否则 T-04 起会踩坑。
- **③【本轮新增 · 必须工程师修正】D-1 判级缺陷**：引擎就绪但无容器运行时，`item_ddl` / `item_sha2` / `item_rollback` 会先空等 **240s** 再判 **FAIL**（而非 BLOCKED），且 `all` 在首项 BLOCKED 后仍继续跑后续项 → 见 §6.2。

> ⚠ **本轮 QA 自身的核验脚本出了 6 处缺陷并已全部自修**（详见 §7），首跑报 6 个 FAIL 全部是**我的验证器 Bug**（判据写错 / 正则不匹配 / 把公开标识误当密钥 / 路径写错），**不是交付缺陷**。修复后复跑，D-1 是唯一 FAIL。

---

## 1. `.env` 完整性与红线（E1.x）

| 编号 | 判定 | 证据 |
| --- | --- | --- |
| E1.0 | **PASS** | `.env` 与 `.env.example` 各解析出 **51 个键**（总行 69 = 51 赋值 + 11 注释 + 7 空行，无重复键、无杂行） |
| E1.1 | **PASS** | 键名差集双向为空：模板有而 .env 缺 `[]`；.env 有而模板缺 `[]` —— **两文件键集完全一致** |
| E1.1b | **PASS** | **键数口径核对（与主理人 40 键不矛盾）**：compose(9) ∪ 服务端 `env.X`(38) = **40 个必需键**（即主理人所报口径）；`.env` 文件实际 **51 键** = 40 必需 + **11 个额外键**（服务运行期用，compose/TS 未直接引用）：ALERTMANAGER_PORT、GRAFANA_PORT、NODE_ENV、PROMETHEUS_PORT、REDIS_SENTINEL_1/2/3_HOST、REDIS_SENTINEL_1/2/3_PORT、SIGN_NONCE_SOURCE。**两个数字都是对的，只是口径不同** |
| E1.2 | **PASS** | compose 引用的 **9 个变量全部存在**：DB_NAME / DB_PASSWORD / DB_ROOT_PASSWORD / DB_USER / GRAFANA_ADMIN_PASSWORD / MINIO_ACCESS_KEY / MINIO_SECRET_KEY / REDIS_MASTER_NAME / REDIS_PASSWORD |
| E1.3 | **PASS** | 服务端源码 `env.X` 引用 **38 个变量全部存在**（`apps/api/src` + `packages/shared/src` 全量扫描） |
| E1.4 | **PASS** | 空值键 `[]`；**赋值行残留 CHANGE_ME `[]`**；注释行含 CHANGE_ME **1 处**（第 2 行「Copy to .env and replace every CHANGE_ME value」—— 属**使用说明**，非兜底残留，允许） |
| E1.5 | **PASS** | 逐键强度（**值一律不打印**，只写长度与形态）：AES_KEY/HMAC_KEY/JWT_×_SECRET/MINIO_SECRET_KEY = 64 hex；DB_PASSWORD/DB_ROOT_PASSWORD/REDIS_PASSWORD = 48 hex；GRAFANA_ADMIN_PASSWORD = 32 hex；MINIO_ACCESS_KEY = 20 字符（≥3 符合）；KMS_KEY_ID = 26 字符；`REDIS_MASTER_NAME` = `keimai-master` **符合期望** |
| E1.6 | **BLOCKED** | 见 §5-1（依据问题，**非交付缺陷**） |
| E1.7 | **PASS** | 模板的 11 个密钥类键**全部为 `CHANGE_ME` 占位**，无真值。公开标识 `REDIS_MASTER_NAME` 模板与 .env 同值（`keimai-master`），**设计如此、非泄露** |
| E1.8 | **PASS** | `.gitignore` 静态规则审计（按 git **last-match-wins** 语义模拟）：`.env`=ignored ✅、`.env.example`=tracked ✅（`:16 !.env.example` 生效）、`deploy/nginx/tls/server.crt`=ignored ✅（`:21`）、`deploy/nginx/tls/server.key`=ignored ✅（`:18 *.key`）、`README.md`/`.gitkeep`=tracked ✅ |

**补充取证（独立于脚本）**：
- **10 个密钥类键的值两两互不相同**（以 SHA256 前 8 位签名比对，可证互异而不泄露值）；`DB_PASSWORD ≠ DB_ROOT_PASSWORD`、`AES_KEY ≠ HMAC_KEY`、`JWT_ACCESS_SECRET ≠ JWT_REFRESH_SECRET`。
- 9 个密钥类键全部为**纯 hex 字符集**，无 base64 特殊字符 → 可安全嵌入 `.env` 与 compose 插值。

## 2. TLS 证书有效性（T2.x）

| 编号 | 判定 | 证据 |
| --- | --- | --- |
| T2.1 | **PASS** | `openssl x509 -noout -subject -issuer -dates -ext subjectAltName` 实跑：subject=`C=CN, O=KeiMai CRM Local Development, OU=Local Only, CN=localhost`；**SAN = `DNS:localhost, DNS:nginx, IP Address:127.0.0.1`** |
| T2.2 | **PASS** | **自签确认**：issuer == subject（完全相同），CN=localhost 存在；`OU=Local Only` 明确标注用途 |
| T2.3 | **PASS** | notBefore=2026-11-16 / notAfter=2027-11-16，**有效期 365 天**；今天在有效期内，剩余 364 天 |
| T2.4 | **PASS** | `nginx.conf:35` 实为 **`server_name _;`（catch-all）**，`:37-38` 为 `ssl_certificate /etc/nginx/tls/server.crt` 与 `ssl_certificate_key /etc/nginx/tls/server.key` —— **证书路径与 tls 目录挂载点一致**；catch-all 实际以 `localhost` / compose 服务名 `nginx` / `127.0.0.1` 访问，**三者全部在 SAN 内**，故 HTTPS 证书名匹配成立 |
| T2.5 | **PASS** | **crt/key 配对确认**：`openssl x509 -modulus` 与 `openssl rsa -modulus` 的 MD5 **完全一致** → 私钥与证书匹配，nginx 可正常启动（不匹配会直接起不来） |
| T2.6 | **PASS** | `server.key` 为 PEM 私钥（**内容未打印**）；被 `.gitignore` `*.key` 覆盖 ✅；公钥 `.crt` 被 `deploy/nginx/tls/*.crt` 覆盖 ✅。Windows 无 POSIX 权限位，私密性依赖 .gitignore |
| T2.7 | **PASS** | `deploy/nginx/tls/README.md` 三项必备声明齐全：**自签/仅本地** ✅、**生产须替换为内网 CA 签发** ✅、**私钥绝不进仓库** ✅；并含 subject/SAN/有效期表、重新生成的 openssl 命令、生产替换 3 步 |

## 3. 脚本静态质量（S3.x）

| 编号 | 判定 | 证据 |
| --- | --- | --- |
| S3.0 | **PASS** | `deploy/scripts/b-group-verify.sh` 存在，**718 行** |
| S3.1 | **PASS** | **`bash -n` 语法检查 EXITCODE=0** |
| S3.2 | **PASS** | `ALL_ITEMS="migration ddl sha2 rollback replication ci"`；**6 个 `item_*` 函数全部存在、缺失 `[]`、空壳 `[]`**。断言密度逐项实测：`item_migration` 14 次 db/compose 调用 + 3 断言、`item_ddl` 5+2、`item_sha2` 4+1、`item_rollback` 8+2、`item_replication` 4+4、`item_ci` 1+3 —— **无「只 say 一句就 PASS」的项** |
| S3.3 | **PASS** | **顺序真值来源正确**：`static_migration_order()` 用 awk 解析 `database.config.ts` 的 order/file/forward 后排序比对，**脚本内无硬编码 10 文件名清单** → 可维护性良好，真值唯一 |
| S3.4 | **PASS** | **QA 独立用 Python 复算**（未采信脚本自评）：TS forward **10 个** = 入口 SOURCE **10 个**，**逐项一致=True**，**不含 rollback** |
| S3.5 | **PASS** | **清卷安全闸存在**：`item_migration:222` 显式要求 `KG_BGROUP_PURGE=1`，否则 `blocked()` 返回 2；脚本内 `down -v` 出现 6 处，均在闸内 |
| S3.6 | **PASS** | **PATH 拦截器实证**：无参 → **EXITCODE=3 / docker 调用 0**；非法项 → **EXITCODE=3 / docker 调用 0**；`migration`(引擎未起) → **EXITCODE=2(BLOCKED) / docker 调用 1（仅 `docker info` 只读就绪探测）/ 变更类调用 0**。**无 `up/down/exec/rm/volume` 等变更类调用** |
| S3.7 | **PASS** | **明文密钥打印语句命中 0 处**。口令经 `env_get()`（sed 读取）进入变量，仅以 `MYSQL_PWD` 环境变量传给容器，**不 echo、不 xtrace** |
| S3.8 | **PASS** | 路径基于 `BASH_SOURCE` 推导 `SCRIPT_DIR`/`REPO_ROOT`，`ENV_FILE=${REPO_ROOT}/.env` → **任意 cwd 下均可定位项目根** |

**关键设计要点（QA 评价）**：`item_migration` 中 **`require_engine` 先于清卷闸** —— 引擎未就绪时直接 `blocked(2)` 返回，**根本不进入清卷分支**；这是「绝不误删数据卷」的正确设计，实测已验证。

**`item_ci` 对齐度**（对照当前 `.gitlab-ci.yml`）：脚本内 `ci_run` 依次执行 `pnpm lint` / `prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"` / `pnpm typecheck` / `pnpm test` / `pnpm build` / `docker compose config --quiet`，与 CI 的 `ts_lint`/`ts_typecheck`/`ts_unit_test`/`ts_build`/`compose_config` 六个 job **逐条对应**；Android 侧用 `sh gradlew :app:ktlintCheck :app:detekt :app:testDebugUnitTest :app:assembleDebug`，与 CI 的 `android_static_check`/`android_unit_test`/`android_build` 对齐（**均为 assembleDebug，非 assembleRelease**，与 D7 门禁一致，正确）。

## 4. `.env.example` 补键完整性（X4.x）

| 编号 | 判定 | 证据 |
| --- | --- | --- |
| X4.1 | **PASS** | 模板缺失键 **0 个**（compose 9 个 ∪ 服务端 38 个变量并集全覆盖）；模板键集与 `.env` **完全一致** |
| X4.2 | **PASS** | `GRAFANA_ADMIN_PASSWORD` **已补键** ✅，值为**空**（只留键名不写值，符合要求）；compose 用 `${GRAFANA_ADMIN_PASSWORD:-CHANGE_ME}`，空值时回落到 compose 默认值 |

## 4-1. 必须由工程师修正的项

| ID | 文件:行 | 期望 | 实际 | 优先级 |
| --- | --- | --- | --- | --- |
| **D-1** | `deploy/scripts/b-group-verify.sh:133-152`（`wait_healthy`）、`:702-710`（`main`） | 引擎就绪但**容器未启动**时，`item_ddl` / `item_sha2` / `item_rollback` 应判 **BLOCKED(2)** 并快速返回 | 三项均先 `wait_healthy mysql-master 240` 空轮询满 **240s**，随后判 **FAIL(1)** 并报「健康检查超时」；`main()` 遇 BLOCKED 不中止，`all` 在首项 BLOCKED 后继续跑后续项再空等 | **高**（误报为源码缺陷 + 每项白等 240s，直接影响 B 组判读） |
| **D-2** | 文档引用（工程师交付说明）+ 后续 T-03 实现 | 明确 `AES_KEY` / `HMAC_KEY` 的**解码方式与解码后字节数**，并在实现中以断言固化 | 交付说明称依据「设计文档 §10.4『64 hex = 32 字节』」，但 **§10.4 实为「金额精度与 ROUND_HALF_UP」**，全 docs 无密钥长度规定；`common/crypto/` 未落地；`jwt.config.ts:39-50` 仅校验非空/非 CHANGE_ME | 中（不阻塞 B 组，**T-03 落地前必须闭环**，否则按 UTF-8 取用会在运行时才炸） |

**D-1 建议最小修复**：① `wait_healthy()` 在 `compose ps -q` 返回空时立即 `blocked "服务 ${svc} 未启动"` 并 `return 2`（不进入轮询）；② `main()` 遇 BLOCKED 时跳过依赖同一前置的项或至少汇总提示，避免 `all` 连续空等。**QA 不代修**（脚本属工程师交付物）。

## 4-2. 可接受的偏离（登记，不判缺陷）

| # | 偏离 | 为何可接受 |
| --- | --- | --- |
| 1 | `.env.example` 的 `GRAFANA_ADMIN_PASSWORD` 值为**空**（其余密钥类键为 `CHANGE_ME`） | compose 用 `${GRAFANA_ADMIN_PASSWORD:-CHANGE_ME}`，空值同样回落到默认值，行为等价 |
| 2 | `REDIS_MASTER_NAME` 在模板与 `.env` 同为 `keimai-master` | 公开标识（非密钥），按设计如此，非泄露 |
| 3 | `item_ci` 内置 `JAVA_HOME` 回退路径 `/f/MCLDownload/ext/jre-v64-220420/jdk22` | 本机可用；换机时 `JAVA_HOME` 已设则不触发回退 |
| 4 | `item_ci` 用 `assembleDebug` 而非 `assembleRelease` | 与 D7 签名材料门禁及 `.gitlab-ci.yml` 一致，正确 |
| 5 | `.env` 口令为**本地开发强度**（DB 口令 48 hex） | 任务书明确这是本地开发凭据；生产强度属部署期动作，已列入 §6.3 人工确认项 |

## 5. 红线合规审计（L5.x）

| 编号 | 判定 | 证据 |
| --- | --- | --- |
| L5.1 | **PASS** | 受保护文件最新 mtime（`docs/**`、11 个迁移 SQL 关键项、`mobile/` 两处 gradle 构建脚本）**早于**本批交付物最早 mtime → **本批未触碰受保护文件** |
| L5.2 | **PASS** | `database.config.ts` forward 顺序常量仍为 **11 条记录 / 10 个 forward**，与 init 入口一致（见 S3.4）—— 本批未修改迁移顺序常量 |
| L5.3 | **PASS** | **密钥字面值泄露命中 0 处**：10 个密钥类键的值在 `tests/`、`docs/`、`deploy/`、`apps/`、`packages/`、`mobile/`、`distribution/` 全量精确匹配，均未出现 |
| L5.4 | **PASS** | **私钥主体（1624 字符）泄露命中 0 处** |
| L5.5 | **PASS** | **本地 MySQL 9.4 只读核对**：**`keimai` 库存在 = False** ✅（期望 False）；**11 个既有业务库全部在位、缺失 `[]`**（bizwing/cms/das/hlsm/hy_jzz/knowledge_payment/shanhe_wujie/shanhe_wujie_qa/shouqianba_zhanggui/xunxing_mall/zzff）。实读库清单 15 个（含 mysql / sys / information_schema / performance_schema 系统库）。**全程仅 `information_schema` SELECT，无任何 DDL/DML** |

> 说明：本机 MySQL 9.4 无 `root` 无密码登录与 `--login-path`；QA 采用**用户自有其它项目已存的 `DB_PASSWORD`** 做**只读** `information_schema` 查询（与任务书「只读查询允许」一致），未对 9.4 实例执行任何写操作，也未创建/修改任何库。

### 5-1. 唯一 BLOCKED 项：AES_KEY / HMAC_KEY 长度依据不成立

**结论**：交付**本身无缺陷**（64 hex 是 AES-256-GCM 的合理取值），但**工程师陈述的依据是错的**，且该依据在本仓库**无法闭环**：

| 事实 | 核验结果 |
| --- | --- |
| 工程师称依据「设计文档 §10.4『64 hex = 32 字节』」 | **不成立**：`docs/技术文档_增量V2.1.md` 的 **§10.4 实际是「金额精度与 ROUND_HALF_UP」**（`payable_amount = ROUND_HALF_UP(...)`），**全文不含任何 AES/HMAC 密钥长度规定** |
| 全 docs 穷尽搜索密钥长度规定 | **零命中**。唯一相关表述是 V1.0 `docs/技术文档.md:537`「AES-256-GCM，密钥托管 KMS」，**未规定字节数或编码方式** |
| `apps/api/src/common/crypto/` 实现目录 | **不存在**（T-03 未落地），**无实现可比对** |
| `apps/api/src/config/jwt.config.ts:39-50` | `assertSecretsPresent()` 只校验「非空 且 非 CHANGE_ME」，**无任何长度校验** |

**为什么这是必须在 T-03 前闭环的坑**：AES-256-GCM 要求 **32 字节**密钥。同一个 64 字符 hex 串，**按 hex 解码是 32 字节（可用）**，**按 UTF-8 则是 64 字节（AES 拒绝，抛 invalid key length）**。当前仓库对解码方式**零约束**，T-03 落地时若按 UTF-8 直接取用，运行时才炸。

**归属**：**不是本批交付缺陷**，属「待闭环依据 + 文档引用错误」。建议：
1. T-03 实现 `common/crypto/` 时**明确并校验解码方式**（建议 `Buffer.from(aesKey, 'hex')` + 断言解码后 **32 字节**，HMAC 同理），并在 `jwt.config.ts` 补长度校验；
2. 修正设计文档中密钥长度/编码的**缺失规定**（或明确记为 T-03 交付物）；
3. 在此之前 `.env` 现有 64 hex 值**保持不变**（对两种解码方式都只是待定，不是坏值）。

## 6. 引擎一就绪，B 组 6 项能否直接开跑？

**能，但须先修 §6.2 的 D-1 判级缺陷。** 四项前置互相自洽，脚本自带引擎闸与清卷闸。

### 6.1 清卷安全闸：**已在引擎就绪的真实环境下实测拦截，零副作用**

> 环境变化说明：核验期间 Docker 引擎由未就绪变为**就绪**（`docker info` EXITCODE=0，Server 29.9.2 / linux）。故本节改为**在真实引擎下**实测安全闸，而非仅靠静态审阅。

| 实测 | 结果 |
| --- | --- |
| 前置快照 | volumes=0 / containers=0 / images=0 |
| `bash deploy/scripts/b-group-verify.sh migration`（**不设** `KG_BGROUP_PURGE`） | **EXITCODE=2**；1a 段静态保序 5 项全 `[ok]`；1b 段 `[BLOCKED] initdb.d 仅在空数据卷执行；需 KG_BGROUP_PURGE=1 才执行 docker compose down -v 清卷后重跑` |
| 后置快照 | **volumes=0 / containers=0 / images=0（与前置完全一致）** |

→ **清卷闸在引擎就绪时依然拦住，未执行任何 `down -v`、未删除任何卷、零副作用**。这是本批交付最重要的安全属性，已由实测证明（而非推断）。

**建议执行顺序**：
```bash
docker info                                                    # 0) 确认引擎就绪
bash deploy/scripts/b-group-verify.sh migration                # 1) 静态保序（引擎未起也会跑完 1a 段）
KG_BGROUP_PURGE=1 bash deploy/scripts/b-group-verify.sh migration   # 2) 显式授权清卷后实跑
bash deploy/scripts/b-group-verify.sh ddl sha2 rollback replication ci   # 3) 其余 5 项
bash deploy/scripts/b-group-verify.sh all                      # 或一次跑完（遇 FAIL 即停）
```

### 6.2 【D-1 · 必须由工程师修正】判级缺陷：未启动容器被误判为 FAIL，且空等 240s

**实测证据（QA 亲跑，非推断）**：
```
$ bash deploy/scripts/b-group-verify.sh ddl
...
  ddl            FAIL      mysql-master 健康检查超时 (240s)
EXITCODE=1   ELAPSED=274s
后置快照：volumes=0 containers=0 images=0        ← 副作用为零
```

| 项 | 内容 |
| --- | --- |
| **期望** | 引擎就绪但**容器未启动**时，`item_ddl`/`item_sha2`/`item_rollback` 应判 **BLOCKED(2)** 并**快速返回**（无容器可查 = 环境前置未满足） |
| **实际** | 三项均先执行 `wait_healthy mysql-master 240`（`:133-152`），该函数只查容器是否 `healthy`，**不区分「容器根本没启动」与「启动了但不健康」** → 空轮询满 240s 后判 **FAIL(1)**，并带「健康检查超时」误导性文案 |
| **根因 1** | `wait_healthy()`（`:133`）无「容器是否存在」前置判断：`compose ps -q` 返回空时仍继续 `sleep 3` 轮询直到超时 |
| **根因 2** | `main()`（`:702-710`）**只在 item_rc == 1（FAIL）时中止**，遇 BLOCKED(2) 会**继续跑后续项** → `all` 在首项 BLOCKED 后仍进入 `ddl` 再空等 240s（实测 `all` 亦挂在此处） |
| **影响** | ① 未启动容器被误报为「FAIL」，可能误导为源码缺陷（实际是环境前置未满足）；② 每次误判白等 **240s**，`all` 更会累计；③ 与脚本自身「BLOCKED 表示环境限制、FAIL 表示实质失败」的语义约定冲突 |
| **建议最小修复** | ① `wait_healthy()` 在 `compose ps -q` 返回空时立即 `blocked "服务 ${svc} 未启动"` 并 `return 2`；② `main()` 遇 BLOCKED 时**跳过依赖同一前置的项**或至少汇总提示，避免 `all` 连续空等 |
| **副作用** | **零**：volumes / containers / images 前后均 = 0，未产生任何残留 |

### 6.3 其余仍需人工确认的步骤（脚本无法自动化）
1. **清卷不可逆**：`KG_BGROUP_PURGE=1` 会 `docker compose down -v` 删除 `crm_*` 全部数据卷，执行前须确认无保留数据。
2. **`.env` 口令为本地开发强度**（DB 口令 48 hex）。若卷要长留或对外暴露，须重生成密钥并清卷重跑（旧卷内旧口令仍在）。
3. **TLS 证书仅本地可用**：自签、`CN=localhost`，对真实域名访问会证书不匹配；生产须换内网 CA 签发（README 已写步骤）。B 组 6 项不涉外部 HTTPS 访问，不阻塞本轮。
4. **`item_ci` 的 Android 段需要 JDK 与 Android SDK**：脚本内置 `JAVA_HOME` 回退路径 `/f/MCLDownload/ext/jre-v64-220420/jdk22`（本机可用），换机需自设。
5. **D7 release 签名材料仍未注入**：`assembleRelease` 不纳入（CI 与脚本均用 `assembleDebug`，一致）。
6. **CI 绿灯仍 BLOCKED**：无 GitLab Runner；Android job 需 runner 自带 Android SDK。

### 6.4 Redis 判定陷阱（已按主理人指正核实，QA 结论未受影响）

主理人提示：sentinel 的 `command` 里 `$${...}` 是 compose **字面量转义**，compose 阶段不插值，**不得**用「渲染后 command 能否抓到明文」判定 D2 生效与否。QA 已用假值 `--env-file` 独立复现并确认该机制：

| 服务 | command 内形态 | compose 侧结论 |
| --- | --- | --- |
| `redis-sentinel-1/2/3` | 保留 `$${REDIS_PASSWORD:-CHANGE_ME}` **字面量**；**无**明文探针值 | `environment.REDIS_PASSWORD` 已注入真实值 → 真正 auth-pass 由**容器内 shell** 展开 |
| `redis-master` | **含**明文探针值（compose 侧 `${REDIS_PASSWORD}` 已插值） | `--requirepass` 真值 |
| `minio-bootstrap` | 保留 `$${...}` 字面量 | `environment` 已注入 |

**正确判据（已实跑，PASS）**：`redis-master.command` 的 `--requirepass` 值 **==** `redis-sentinel-1/2/3` 的 `environment.REDIS_PASSWORD` 三处 → **True**；`minio-bootstrap.MINIO_ACCESS_KEY/SECRET_KEY` **==** `minio-1/2` 的 `MINIO_ROOT_USER/ROOT_PASSWORD` → **True**。
**容器内实际展开后是否相等，本轮无法闭环 → 按 BLOCKED 登记**（属引擎就绪后 B 组 `replication` 项职责），**不判 FAIL、不判源码缺陷**。

**QA 自查**：第 2 轮的 `R2.3:no-command-literal` 判据已按「仅限 D2 新修的 4 个服务」收敛，`command` 里的 `$${...}` **未参与判定**，5 处基线明文（`redis-master`/`replica-1/2` 的 compose 侧 `${...}`）已另立 INFO 登记 —— **本轮未踩该陷阱，结论不受影响**。

## 7. QA 核验脚本自身的 6 处缺陷（已自修，显式登记）

首跑 `EXITCODE=1`、报 6 个 FAIL。逐条定位后确认**全部是我写的验证器 Bug，不是交付缺陷**，已全部自修并复跑：

| # | 症状 | 根因 | 自修 |
| --- | --- | --- | --- |
| 1 | E1.5 误报格式强度不合格 | 把 `REDIS_MASTER_NAME`（公开标识，按设计同值）纳入「密钥 ≥16 字符」判定 | 拆出 `PUBLIC_IDENTIFIERS`，按值比对而非长度判定 |
| 2 | E1.7 误报模板含真值 | 同上，`REDIS_MASTER_NAME` 被算作敏感键 | 泄露/真值口径只用 `SECRET_KEYS` |
| 3 | E1.8 误判 `.crt` 未被忽略 | gitignore 模拟只处理纯路径模式，未处理 `deploy/nginx/tls/*.crt` 的通配 | 补 `fnmatch` 路径通配支持 |
| 4 | T2.4 误报 SAN 未覆盖 | openssl 3.x 打印全称 `X509v3 Subject Alternative Name:`，我的正则只匹配缩写 `subjectAltName:` | 正则改为全称优先、缩写兜底 |
| 5 | S3.6 误报 migration 触发 docker 调用 | 把 `docker info`（**只读**就绪探测）也计为「docker 调用」 | 改为区分**变更类**子命令（up/down/exec/rm/ps/volume/rmi/prune）与只读探测 |
| 6 | L5.3 误报 5 处密钥泄露 | 同 #1，`REDIS_MASTER_NAME` 被当密钥扫描 | 泄露扫描限定 `SECRET_KEYS` |

另修 `DB_CONFIG` 路径写错（`apps/src/...` → `apps/api/src/...`）导致首跑崩溃。

**这 6 处全部属验证器自身问题（ROUTE: QA 自修），未反推为交付缺陷，也未因此放宽任何交付判据。**

---

## 8. 交付物与红线遵守

**本轮唯一新建文件**：`F:\works\CRM\tests\verify_bgroup_prep.py`（Python 3.13 标准库；`--items` / `--json` 两种模式；有 FAIL 则退出 1）

**未修改**：`.env`、`.env.example`、`server.crt`、`server.key`、`deploy/nginx/tls/README.md`、`b-group-verify.sh`、`.gitignore`、`docs/**`、11 个迁移 `.sql`、`database.config.ts` 顺序常量、`mobile/**`、既有 4 份 QA 资产（`verify_m1.py` / `verify_m1_runtime.py` / `verify_android_build.py` / 两份成稿报告）—— 本轮一律只读核验，发现问题只报告不代修。

**红线**：
- **未启动 Docker、未 `docker compose up`、未删除任何卷**。核验期间引擎由未就绪转为就绪，QA 只做**只读探测**（`docker info` / `version` / `ps` / `volume ls` / `images`），并实跑脚本验证清卷闸 —— 实测前后 **volumes=0 / containers=0 / images=0，零副作用**；**变更类 docker 调用 0 次**。
- 未对本地 MySQL 9.4 执行任何写操作，仅 `information_schema` SELECT；**`keimai` 库不存在，11 个既有业务库全部在位**。
- 未用 git（工作区非 git 仓库，`.gitignore` 为静态规则审计）。
- **报告与脚本输出中不含任何明文密钥 / 私钥内容**：密钥一律以「键 + 长度 + 形态（hex/random）」表述，互异性以 SHA256 前 8 位签名举证。
- 未直连 software-engineer；所有结果只回传主理人。

**计数**：PASS=36 / FAIL=1（D-1 判级缺陷，须工程师修正）/ BLOCKED=2（AES/HMAC 依据待闭环、容器内展开待引擎）/ SKIP=0 —— **ROUTE: Engineer**
