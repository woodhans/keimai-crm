# M1 第 2 轮回归 · 修复证据（主理人汇编）

| 项 | 内容 |
|---|---|
| 文档编号 | KM-M1-FIX-EVIDENCE-2026-11-15 |
| 汇编人 | 齐活林（主理人） |
| 日期 | 2026-11-15（v2，按工程师最终报告更正） |
| 用途 | 供 `tests/verify_m1_runtime.py --round2 --execute --fix-evidence` 使用 |
| 来源 | ① `software-engineer` #11 最终交付报告（IS_PASS: YES） ② 主理人独立复核 7 条验证命令 |
| 性质 | **编排汇编**，不代写工程师结论、不代写 QA 判定 |

> **v2 更正**：按工程师最终报告修正了三处——① `test_26` 状态由「推断 PASS」改为「未单独证实」；② 补入「后台 exit code 0 通知不是验证通过」的警示；③ 移除过期的「14:45 后无新写入」时序描述（工程师 15:0x 又改了 `database.config.ts` 并重跑全部 7 条，`apps/api/dist` mtime 15:06）。另补充 D9 单一来源说明与 CI 细节。

---

## 0. 启动授权摘要（`--authorize`）

主理人于 2026-11-15 显式下发第 2 轮回归启动指令。
依据：工程师已回报 `IS_PASS: YES（功能与验证口径）` + V1–V5 全绿 + V6 的 4 个 FAIL 逐条定位；主理人独立复核前 6 条结果一致。
按 SOP 2 轮硬上限，本轮为**最后一轮**；若仍有失败项直接列 Known Issues 收口，不进第 3 轮。

**D8 / D9 裁决：批准，不回滚。** 二者是 D1 修好后才逐层暴露的构建链阻断，属同类 BugFix 的最小修复，且引擎未启动前无法用别的方式达成 A 组转绿。若判越界回滚，`pnpm build` / `pnpm test` 会退回 FAIL。

---

## 1. 工程师 #11 最终交付核心

### 1.1 文件清单摘要
**新增 7 个**：`.prettierrc`、`packages/shared/vitest.config.ts`、`apps/api/vitest.config.ts`、`deploy/mysql/init/01_keimai_migrations.sql`、`deploy/nginx/tls/.gitkeep`、`deploy/nginx/tls/README.md`、`packages/shared/src/index.browser.ts`（D9）。

**修改**：`dedup.util.ts`（删第 11 行 ` as const`）、`docker-compose.yml`（3 sentinel + minio-bootstrap 共 4 处 environment 补键、mysql-master 增 migrations 挂载）、`.gitlab-ci.yml`、`deploy/README.md`、`apps/api/src/config/database.config.ts`（Prettier 格式化 + 两处 `// prettier-ignore` 自修）、`apps/admin/postcss.config.js`（D8）、`apps/admin/vite.config.ts`（D9）。
另 Prettier `--write` 纯格式改写 23 个文件（42 扫描 / 19 unchanged），无语义影响。

**明确未碰**：`docs/**`、11 个 `.sql` 内容、`tests/**`、`mobile/**`、根 `.env`、密钥材料、ESLint 配置、`apps/admin/package.json` 的 `"type"`、迁移顺序常量、`pnpm-lock.yaml`、`settings.gradle.kts`、D7；未连本地 MySQL、未启动 Docker daemon、未跑容器命令、未 git commit；临时诊断副本与日志已清理。

### 1.2 D3 保序方案
采用 `.sql + SOURCE` 单一入口（非 .sh）。`deploy/mysql/init/01_keimai_migrations.sql` 第 13–22 行恰 **10 条行首 SOURCE**，程序化比对 `database.config.ts` 的 `MIGRATION_EXECUTION_ORDER` 结果 `ORDER MATCH = True`，`V2.1.1__rollback_v1_templates.sql` 已排除（仅注释提及、未删/未改名/未接入）。
顺序：`V2.1__create_increment_tables` → `V2.1__alter_v1_tables` → `V2.1__seed_enums_and_config` → `V2.1.1__alter_tpl_template` → `V2.1.1__create_template_tables` → `V2.1.1__migrate_v1_templates` → `V2.1.1__seed_templates` → `V2.1.2__perf_user_scope` → `V2.1.2__alter_tpl_transfer` → `V2.1.2__seed_defaults`。
顶层 `deploy/mysql/init/` 只有这一个 `.sql`；11 个原始脚本经 `./apps/api/src/migrations:/docker-entrypoint-initdb.d/migrations:ro` 挂在**子目录**，规避 `V2.1.1__*` < `V2.1.2__*` < `V2.1__*`（`.`=46 < `_`=95）的字母序陷阱。
⚠️ 受「不启动 Docker daemon」约束，**仅静态保序 + compose 配置校验，无容器运行时实证**；`deploy/README.md` 已写 `.sh` 备选与「空卷才执行 / 补跑前 `docker compose down -v`」。若 B 组发现官方镜像批处理不支持 `SOURCE`，按 README 备选切换。

### 1.3 D8 / D9 越界追加项（已批准，不回滚）
- **D8** `apps/admin/postcss.config.js` 第 1 行 `module.exports =` → `export default`（文件名不变）。根因：`"type":"module"` 下 Vite 用原生 `import()` 加载 PostCSS 配置抛 `ReferenceError: module is not defined in ES module scope`。**`tailwind.config.js` 完全没有改动**，仍是 `module.exports = {`，`preflight: false` / `content` / `theme.extend.colors.brand` / `plugins: []` / JSDoc 全部原值保留。保留 CJS 是**实测不需要改**：Tailwind 3.4 由 jiti 加载、自行转译 CJS，修掉 PostCSS 层后 `✓ built in 8.96s`。文件名不变保住了 C13.3 / test_26 的路径断言。
- **D9** D1 修好后 admin build 才真正跑到 Rollup，报 `"createHash" is not exported by "__vite-browser-external"` —— `src/index.ts` 桶文件 re-export 了 `dedup.util.ts`(`node:crypto`) 与 `canonical.util.ts`(createHmac/hkdfSync)。曾试 `rollupOptions.external: ['node:crypto']`，build 虽变绿但产物首行残留 `import"node:crypto";`（浏览器运行时必炸），**已主动撤销**；最终新增 `packages/shared/src/index.browser.ts`（只 re-export 9 enum + 2 constant + error-codes + event-catalog + money/time + 4 dto，排除两个 Node-only 工具），`apps/admin/vite.config.ts` 别名指向它，`src/index.ts` 一字未改（Node/API 出口，API 与未来 Android 等价实现仍需签名工具）。构建产物中 `node:crypto` 出现次数 = **0**。
- **单一来源保证**：`index.browser.ts` 不是复制常量，而是 `export *` 从**同一批源文件**再导出。`apps/admin/src` 目前唯一用到的是 `App.tsx:8` 的 `APP_CONTRACT`（定义在 `defaults.constant.ts`，已含于 browser 入口），**不需要** `DEDUP_*` / `CANONICAL_*` / `SIGNING_KEY_*`，因此不存在重复实现。若将来 admin 真要用签名算法，属需 Web Crypto 的架构决策，应另立设计而非前端复制。

### 1.4 工程师 V1–V5 真实结果（最后一轮完整重跑，非增量；15:0x）
| 编号 | 命令 | 结果 |
|---|---|---|
| V1 | `pnpm typecheck` | **0**，4 successful / 4 total |
| V2 | `pnpm build` | **0**，3/3；`apps/api/dist/main.js`、`apps/admin/dist/index.html`(448 B) + assets/（JS 564,925 B）均产出 |
| V3 | `pnpm test` | **0**，4/4；三包均 `No test files found, exiting with code 0`；**仓库测试用例数 = 0**（`--passWithNoTests` 仍在，属「运行器不再失败」而非「测试通过」） |
| V4 | `prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"` / `eslint .` | **0 / 0**；Prettier 报 `All matched files use Prettier code style!` |
| V5 | `docker compose -f docker-compose.yml config --quiet` + 假值 `--env-file` 探针 | **0**；21 服务；3 sentinel 与 minio-bootstrap 的 4 组凭据展开值与 master/minio-1 一致；mysql-master volume targets 含 `/docker-entrypoint-initdb.d/migrations`；**仅 nginx 暴露 443**；探针文件已删除，无真实密钥落盘 |

### 1.5 V6 `verify_m1.py --no-report`（**无有效真实工作区 EXITCODE**）
在**真实工作区**直接跑会因 `new_files()` 的 `ROOT.rglob("*")` + 严格 UTF-8 `read()` 遇到 node_modules/dist/二进制 gradle-wrapper.jar 而卡死（8m32s / 516s CPU / 786 MB / 零输出），工程师 `Stop-Process` 终止。
⚠️ **后台通知 `CboynF completed with exit code 0` 不是验证通过** —— 那只是杀掉 python 子进程后 shell wrapper 的 `echo V6_REAL_EXIT=...` 正常结束。**任何第 2 轮判定都不得据此判绿。**

改在 **纯源码快照**（`%TEMP%` 副本，排除 node_modules/dist/.gradle/*.jar，日志写副本外，PATH 前置 PortableGit bash）跑同一脚本 → `TOTAL=101 PASS=97 FAIL=4 SKIP=0, EXIT=1`：

| cid | 现象 | 归因 |
|---|---|---|
| C1.1 | 文件数 97 vs 硬编码基线 84 | #4/#5/#11 已授权新增文件导致，**QA 资产基线陈旧** |
| C12.2 | `pnpm-lock.yaml` 命中 `d3-timer` | recharts 传递依赖名，本轮未改 lockfile，**脚本扫描范围问题** |
| C13.1 / C13.2 | `bash -n` exit=1，stderr 全问号 | 沙箱把 Python 子进程的 `bash` 解析到 WSL 并拦截 `wsl.exe`；**直接在 shell 跑 `bash -n deploy/mysql/backup.sh` / `restore.sh` 均 EXIT 0** |

⭐ **C2.6 / C2.7 已从 FAIL 修回 PASS**：工程师自己的 Prettier 格式化曾拆散 `filter((item) => item.forward)` / `filter((item) => !item.forward)` 字面量，已用 `database.config.ts` 两处 `// prettier-ignore` 恢复（属自引入自修复的回归，如实登记）。C2/C3/C4/C5/C6/C7/C8/C9/C10/C11/C14 全部 0 FAIL → **D1–D6 + Prettier 未破坏任何实质静态契约**。D9 新增文件亦未影响：C1.2（`src/index.ts` re-export 目标存在）PASS。

**C13.3 与 test_26 的最终状态（QA `R2.0` 硬门禁所需）**：
- `C13.3`：**PASS**（工程师具名确认）。C13 分类 PASS=3 / FAIL=2，具名 FAIL 恰为 C13.1、C13.2；Grep 复核 `apps/admin/tailwind.config.js:10` 的 `preflight: false` 完好、第 7 行仍为 `module.exports = {`。
- `test_26`：⚠️ **「前置条件成立，整体状态未单独证实」，不得写成 PASS**。其 `preflight: false` 断言前置条件完好（`verify_m1.py:1981-1982` 依赖的正是上面那一行），但该 unittest 内含 `bash -n` 子进程，在同一快照里会被同一沙箱拦截；快照汇总 `run=28 failures=4`，工程师**没有单独隔离 test_26**。
- 第 2 轮 QA 必须按 `R2.6` 实跑 `python -m unittest -v tests.test_m1_contracts.M1ContractTests.test_26_bash_syntax_and_android_config` 独立确认；若确被沙箱拦截，按「环境限制」如实登记，**不算源码缺陷、也不冒充通过**。
- 主理人直接 shell 复核：`bash -n deploy/mysql/backup.sh` / `restore.sh` 均 EXIT 0（佐证 C13.1/C13.2 属沙箱拦截而非脚本语法问题）。

### 1.6 工程师结论
`IS_PASS: YES（功能与验证口径）`；「严格零越界改动」如实标 NO（D8/D9，见 §0 裁决，已解除）。按指令**未宣布「构建已打通」**，以 QA 第 2 轮为准。

---

## 2. 主理人独立复核（2026-11-15，同一工作区，14:5x）

| 命令 | EXITCODE | 备注 |
|---|---|---|
| `pnpm typecheck` | **0** | 4 successful / 4 total，3 cached |
| `pnpm build` | **0** | 3 successful / 3 total，2 cached |
| `pnpm test` | **0** | 4 successful / 4 total；turbo 警告 `@keimai/api#test` 无输出文件；0 用例 |
| `pnpm exec prettier --check .` | **1** | 65 文件报 style issues —— **主理人命令口径错误，见 §3.1** |
| `pnpm exec eslint .` | **0** | — |
| `docker compose config --quiet` | **0** | stdout/stderr 空 |
| `python tests/verify_m1.py --no-report` | **被工具超时中断（SIGTERM）** | 与工程师 §1.5 描述的 rglob 全仓扫描卡死一致，构成独立佐证 |

主理人只读核实过 `apps/admin/dist/index.html`(14:41:11)、`apps/api/dist/main.js`(14:41:03) 存在。⚠️ 当时「14:45 后源码侧无新文件写入」的快照**已过期**：工程师随后又改了 `database.config.ts`（两处 `prettier-ignore`）并于 15:0x 重跑全部 7 条，`apps/api/dist` mtime 15:06。**以 §1.4 的最终重跑结果为准。**

---

## 3. 口径澄清（防止第 2 轮误判）

### 3.1 Prettier 命令必须按 CI 口径
- `.gitlab-ci.yml:33` = `pnpm exec prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"`
- `package.json:16` 的 `format` script 同为该 glob
- 仓库**无 `.prettierignore`**，故 `prettier --check .` 会扫到 `tests/*.md` / `docs/*.md` 并报错。主理人的 EXIT 1 属**命令口径差异，不是缺陷**，第 2 轮不得据此判 FAIL。
- 「补 `.prettierignore`」（建议忽略 `docs/`、`tests/`、`node_modules/`、`dist/`、`mobile/build/`）登记为**非阻塞改进项**。

### 3.2 V6 的 4 个 FAIL 属 ROUTE: QA 自修范畴
`tests/verify_m1.py` 是 QA 资产，工程师无权修改。第 2 轮 QA 应自行：
1. 把 C1.1 文件数基线从 84 更新到当前实际值（或改为动态「不少于基线」）；
2. 给 `new_files()` 加排除规则（`node_modules/`、`dist/`、`*.jar`、`pnpm-lock.yaml`、二进制），使脚本能在真实工作区直接运行而不卡死；
3. C12.2 / C13.1 / C13.2 逐条独立复核，确认是扫描范围或沙箱限制而非源码缺陷。
修完重跑须回到 **101 项、0 FAIL、0 SKIP**（或如实说明剩余 FAIL 的性质）。

### 3.3 不许伪装通过的项
- `pnpm test` EXIT 0 是 **0 用例 + passWithNoTests**，第 5 项「单测真实执行」仍是缺口，INFO 单列、不计 PASS。
- `apps/api/src` 的 `@keimai/shared` import 命中 0 处（工程师 Grep 复核，也无 DEDUP_/CANONICAL_/APP_CONTRACT 引用）属阶段特征，typecheck 全绿含空通过水分，INFO 单列。
- 后台 `exit code 0` 通知不是 V6 通过（见 §1.5）。
- B 组 6 项（容器 MySQL 8 迁移 / `SHOW CREATE TABLE` / V1.0 三模板 SHA2 比对 / 回滚演练 / Sentinel failover / CI 绿灯）**仍 BLOCKED**，不计 FAIL 也绝不计 PASS。
- **A 组修复通过 ≠ M1 通过**。① M1 通过 = NO ② 放行 T-04 = NO。

### 3.4 其它登记项
- D7（release keystore 材料）只登记不修；`:app:assembleRelease` 仍会卡 `validateSigningRelease`。
- CI 绿灯 BLOCKED（本机无 GitLab Runner）；CI 里用 `sh gradlew` 规避可执行位问题，`android_build` 用 `:app:assembleDebug` 而非 assembleRelease（因 D7 未修，跑 release 必红）。
- 工程师接受 APK 精度修正：「0 个手写业务类，仅 3 个 AGP 自动生成桩类 R / R$xml / BuildConfig」；并确认不直连 QA，所有信息经主理人中转。

### 3.5 R2.6 四个 FAIL 的主理人裁决（分层，2026-11-15）

QA 拒绝自行把 4 个 FAIL 抹成绿、担心「改考卷迁就答卷」，该顾虑成立。故**不是无差别放行**，逐条裁决如下：

| cid | 裁决 | 边界与依据 |
|---|---|---|
| C1.1（硬编码 84 vs 实际 97） | ✅ **授权修，但改为动态「≥ BASELINE_ORIGINAL(84)」**，不得硬编码 97 | 属实施事实（#4/#5/#11 授权新增文件），非架构决策，**不需架构师确认**。保留 84 常量可追溯，报告须逐文件列出新增项。不得改动该 cid 的判据语义。 |
| C12.2（`pnpm-lock.yaml` 命中 `d3-timer`） | ✅ **随扫描排除规则自然消除**，不单独改断言 | 生成物本就不在源码扫描范围；本轮未改 lockfile。 |
| C13.1 / C13.2（`bash -n` 被沙箱拦成 `?????`） | ⛔ **BLOCKED（环境限制）** | **不修断言、不重试、不以任何方式绕过 `wsl.exe` 黑名单、不判源码缺陷**。QA 该立场正确。主理人直接 shell 复核两个脚本 `bash -n` 均 EXIT 0，仅作佐证登记。 |
| C2.6 / C2.7（Prettier 拆散字面量） | ✅ 工程师已用两处 `// prettier-ignore` 修回 PASS，第 2 轮独立复验 | 属自引入自修复的回归，如实登记。 |

**扫描器修复授权（严格边界）**：仅允许给 `new_files()` 增加排除规则（`node_modules/`、`dist/`、`.gradle/`、`*.jar`、`pnpm-lock.yaml`、二进制文件），使脚本能在真实工作区直接运行而不卡死。**不得改动任何 cid 的 PASS/FAIL 判据语义、不得删除或弱化断言**。这是验证器工程维护，不是改考卷。

**R2.6 判定口径改为**：「**无新增源码缺陷类 FAIL**」即 PASS；所有 BLOCKED / 环境项 **INFO 单列，不计 PASS 也不计 FAIL**；`vm.rc == 0` **不再作为唯一判据**。若出现任何不属于上述三类的新 FAIL，逐条给 cid + loc + expected + actual 并判 `ROUTE: Engineer`（按 `R2.6:fail-triage`，不得笼统归为 unrelated）。

**执行方式（正式计数来源）**：第 2 轮**先在真实工作区直接跑**（这本身就是扫描器修复的验收），**正式计数以真实工作区结果为准**。若真实工作区因 `wsl.exe` 拦截导致 C13.1/C13.2 仍 exit 1，按 BLOCKED 登记，**不得退回纯源码快照跑来「洗绿」**。纯源码快照仅作补充证据，不作正式计数来源。

**R2.2d（`node:crypto` 产物扫描）**：保持 **PASS/FAIL，不降 INFO**。D9 的核心结果就是浏览器包内不得有 `node:crypto`（残留 = 浏览器运行时必炸 = D9 未修好 = `ROUTE: Engineer`）。这是功能判定，不是形态判定。

---

## 4. 第 2 轮启动条件核对

| 条件 | 状态 |
|---|---|
| 工程师 `IS_PASS` + V1–V6 结果 | ✅ 已回报（本文件 §1） |
| `--fix-evidence` 证据文件真实存在 | ✅ 本文件（v2） |
| 主理人显式启动指令（`--authorize`） | ✅ §0，另见下发消息 |
| `tests/verify_m1_runtime.py --round2` 双门禁 | ✅ 准备模式自检 EXIT 0；缺参数 REFUSED(2) |
| Docker Desktop 引擎 | ❌ 未启动 → B 组继续 BLOCKED（不影响 A 组第 2 轮） |

---

## 5. 第 2 轮必须回答的两个问题

1. **现在能否宣告 M1 通过？** 预期 NO。
2. **能否放行 T-04？** 预期 NO。

即便 A 组全部转绿，B 组 6 项仍需用户启动 Docker Desktop 引擎、注入 `.env` 与 TLS 证书、`docker compose down -v` 清卷后补跑。
