# 008 · `verify_android_build.py` 的 mtime 取证基线已过期（含本轮 `app/build.gradle.kts`）

| 项 | 内容 |
|---|---|
| 编号 | 008 |
| 状态 | **OPEN（待 QA 侧裁决）** |
| 级别 | 低（流程/守卫基线，不影响业务功能） |
| 发现时间 | 2026-12-09 |
| 相关 | `tests/verify_android_build.py`、`docs/更新记录.md` §5 D-05 / D-06 |

## 现象

`python tests/verify_android_build.py` 实跑结果：

```
SUMMARY: total=51  PASS=47  FAIL=3  SKIP=1
FAILED CHECKS:
  - untouched: mobile build scripts + local.properties :: newer_or_equal(未授权)=['mobile/app/build.gradle.kts']
  - untouched: docs/**  :: 12 个文件晚于参照时点
  - untouched: *.sql    :: 6 个文件晚于参照时点
```

## 根因

脚本的「受保护文件未被触碰」断言用 **mtime 取证**：

```python
bugfix_ts = min(p.stat().st_mtime for p in (VERSIONS_TOML, GRADLE_PROPERTIES))
# 实测参照时点 = 2026-11-15 13:36:23（Android BugFix 那一轮）
```

任何晚于该时点的文件都会被判「越界触碰」。但后续**已获授权**的任务必然产生更晚的 mtime：

| 分组 | 晚于参照时点的文件 | 授权来源 |
|---|---|---|
| `mobile build scripts` | `mobile/app/build.gradle.kts` | 本轮 APP 端开发（用户明确要求开发 `F:\works\CRM\mobile`）；新增 `API_BASE_URL` `buildConfigField`（端侧要知道服务器地址）与 `tasks.withType<Test>().configureEach { useJUnitPlatform() }`（跑 JUnit5 单测） |
| `docs/**` | 12 个（含 `产品需求_增量V2.1.md`、`更新记录.md`、`技术文档_增量V2.1.md`、`system_design.md`、`APP端实现说明_V2.2.md` 等） | V2.1 文档轮次 + 本轮 V2.2（用户要求「新增更新记录文档版本…定义好文档版本号」） |
| `*.sql` | 6 个（含 `V2.1.3__customer_company_profile.sql`、`tests/local_seed_users.sql`、`deploy/mysql/init/00_v1_baseline.sql` 等） | 客户工商字段迁移轮次 + 本地测试账号种子 |

脚本已内置白名单 `POST_BUGFIX_AUTHORIZED = {docker-compose.yml, deploy/mysql/init/01_keimai_migrations.sql}`，说明该机制本就预期「后续授权任务」的存在，只是白名单没有随轮次扩展。

## 处置（本轮）

- **未修改脚本、未放宽任何断言**（避免「为了让检查变绿而改检查」）。
- 静态契约类断言（版本目录、gradle.properties、wrapper、`compileSdk/minSdk`、`RepositoriesMode`、无 init 脚本/镜像注入等）**全部 PASS**，即本轮改动没有越出工程约定。
- 在 `docs/更新记录.md` §5 登记 **D-06**，与既有的 D-05 并列。

## 待裁决选项

| 方案 | 说明 |
|---|---|
| A（推荐） | 由 QA 侧扩展 `POST_BUGFIX_AUTHORIZED` 白名单，把本轮授权产物（`mobile/app/build.gradle.kts`、`docs/**`、`*.sql` 中属授权轮次的文件）显式列出；保留断言对未来「未授权改动」的检出能力 |
| B | 归档该 mtime 取证断言（改为只保留 SHA256 快照比对），前提是仓库纳入版本控制（有 `.git` 后 mtime 取证本就失去意义） |
| C | 把参照时点改为「每轮开始时记录」，即脚本维护一个「本轮授权起始时间」参数 |

> 无论选哪个，都需要 QA 侧显式决定；在此之前该脚本会持续报 3 项 FAIL，**不代表本轮代码有问题**。
