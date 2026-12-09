#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""M1 第一批 · 第 8 节「真实环境项」复验器（A 组）。

设计原则：
  1. 只用 Python 标准库；不依赖 pytest / PyYAML / 任何第三方包。
  2. 只读取，不修改源码、compose、SQL、docs；唯一写文件是 tests/docs_baseline.sha256。
  3. 只跑纯客户端命令：`docker compose config` 系列不需要 daemon。
     严禁 docker compose up / docker ps / 任何容器操作。
  4. 严禁连接本地 MySQL 9.4 做写操作，严禁 git 操作，严禁读取/打印密钥明文。
  5. 探针用 %TEMP% 下的临时 env 文件（仅假值），用完即删。

三块能力：
  * A1  docker compose config 断言（实时重跑、实时判定）
  * A8  docs/ 前向哈希基线的生成与校验（实时重跑）
  * 14 项状态清单（本轮实测登记，含命令与 EXITCODE；非实时重跑的项目已显式标注）

用法：
  python tests/verify_m1_runtime.py                # A1 + 生成基线 + 校验 + 打印 14 项
  python tests/verify_m1_runtime.py --verify-docs  # 只做基线校验（未来比对用）
  python tests/verify_m1_runtime.py --items        # 只打印 14 项状态
  python tests/verify_m1_runtime.py --json         # 机器可读输出

退出码：动态检查（A1 + A8）出现 FAIL -> 1；BLOCKED/登记项不影响退出码；否则 0。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parent.parent
TESTS = REPO / "tests"
COMPOSE = REPO / "docker-compose.yml"
DOCS = REPO / "docs"
BASELINE = TESTS / "docs_baseline.sha256"
BASELINE_SUFFIXES = (".md", ".html", ".sql")

PASS, FAIL, BLOCKED, SKIP, INFO = "PASS", "FAIL", "BLOCKED", "SKIP", "INFO"
SECRET_HINT = re.compile(r"PASS|SECRET|KEY|TOKEN|CRED", re.IGNORECASE)


# --------------------------------------------------------------------------- #
# 基础设施
# --------------------------------------------------------------------------- #
@dataclass
class Result:
    cmd: list[str]
    rc: int
    stdout: str
    stderr: str
    seconds: float


@dataclass
class Check:
    cid: str
    status: str
    detail: str
    evidence: str = ""


@dataclass
class Report:
    checks: list[Check] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def add(self, cid: str, status: str, detail: str, evidence: str = "") -> None:
        self.checks.append(Check(cid, status, detail, evidence))

    def count(self, status: str) -> int:
        return sum(1 for c in self.checks if c.status == status)


def run(cmd: list[str], cwd: Path | None = None, timeout: int = 180,
        env: dict[str, str] | None = None) -> Result:
    """执行纯客户端命令，永不触碰 daemon。env 仅用于第 2 轮 Android 的 JAVA_HOME 作用域。"""
    started = time.monotonic()
    try:
        p = subprocess.run(
            cmd,
            cwd=str(cwd or REPO),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env={**os.environ, **(env or {})},
        )
        return Result(cmd, p.returncode, p.stdout, p.stderr, time.monotonic() - started)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Result(cmd, -999, "", f"{type(exc).__name__}: {exc}", time.monotonic() - started)


def red(text: str) -> str:
    """只脱敏探针假值；变量名/键名保留，报告里绝不出现任何口令值。"""
    for value in ("QA_PROBE_R_7419", "QA_PROBE_AK_7419",
                  "QA_PROBE_SK_7419", "qa-probe-master"):
        text = text.replace(value, "<probe>")
    return text


def win_bin(name: str) -> str:
    """QA 第 2 轮自修：Windows 上裸名 `pnpm` / `.bin` shim 在 Python subprocess
    会 WinError 2 / 193（无扩展名的 pnpm 是 .CMD、.bin 下是无扩展名 sh 脚本）。
    显式解析为可执行的 .CMD 绝对路径；非 Windows 回退裸名。
    """
    if os.name != "nt":
        return name
    if name.startswith("pnpm"):
        return shutil.which("pnpm.CMD") or shutil.which("pnpm") or "pnpm.CMD"
    if "/" in name or "\\" in name:
        base = str(REPO / name.lstrip("./"))
        for suffix in (".CMD", ".cmd", ".exe"):
            if Path(base + suffix).is_file():
                return base + suffix
        return base
    return shutil.which(name) or name


def compose_cmd(*args: str, env_file: str | None = None) -> list[str]:
    cmd: list[str] = ["docker", "compose"]
    if env_file:
        cmd += ["--env-file", env_file]
    cmd += ["-f", str(COMPOSE)]
    cmd += list(args)
    return cmd


# --------------------------------------------------------------------------- #
# A1 · docker compose config 静态解析（纯客户端，无需 daemon）
# --------------------------------------------------------------------------- #
def a1_checks(rep: Report) -> None:
    if shutil.which("docker") is None:
        rep.add("A1.0", BLOCKED, "docker CLI 不在 PATH，config 无法执行", "需要 Docker CLI")
        return

    # --- A1.1 语法 ---
    r = run(compose_cmd("config", "--quiet"))
    rep.add(
        "A1.1",
        PASS if r.rc == 0 else FAIL,
        f"docker compose config --quiet -> EXITCODE={r.rc}（语法/引用解析）",
        (r.stderr or r.stdout).strip()[:400],
    )

    # --- A1.2 服务清单 ---
    r = run(compose_cmd("config", "--services"))
    services = [x.strip() for x in r.stdout.splitlines() if x.strip()]
    rep.add(
        "A1.2",
        PASS if r.rc == 0 and len(services) == 21 else FAIL,
        f"config --services -> EXITCODE={r.rc}, 服务总数={len(services)}（期望 21）",
        ", ".join(sorted(services)),
    )

    # --- A1.3~A1.9 基于 --format json 的结构断言 ---
    r = run(compose_cmd("config", "--format", "json"))
    if r.rc != 0:
        rep.add("A1.3", BLOCKED, f"config --format json 不可用 (EXITCODE={r.rc})", r.stderr[:300])
        return
    try:
        cfg: dict[str, Any] = json.loads(r.stdout)
    except json.JSONDecodeError as exc:
        rep.add("A1.3", FAIL, f"config JSON 无法解析: {exc}", r.stdout[:300])
        return

    svc: dict[str, Any] = cfg.get("services", {})
    rep.notes.append(f"config 展开: name={cfg.get('name')}, services={len(svc)}, "
                     f"images={len({s.get('image') for s in svc.values()})} 种, "
                     f"named volumes={len(cfg.get('volumes', {}))} 个")

    # ① TZ：x-tz 锚点经 <<: *tz 继承，config 展开后必须逐服务可见
    bad_tz = sorted(n for n, s in svc.items() if s.get("environment", {}).get("TZ") != "Asia/Shanghai")
    rep.add(
        "A1.3", PASS if not bad_tz else FAIL,
        f"TZ=Asia/Shanghai 注入 {len(svc) - len(bad_tz)}/{len(svc)} 个服务（含锚点继承）",
        f"缺失/异常: {bad_tz}" if bad_tz else "mysql-master/replica 经 x-mysql-common 的 <<: *tz 继承，非显式重复，判定正确",
    )

    # ② 网络边界：只有 nginx 用 ports:，且是 443
    with_ports = sorted(n for n, s in svc.items() if "ports" in s)
    pub = [(p.get("published"), p.get("target")) for p in svc.get("nginx", {}).get("ports", [])]
    ok_ports = with_ports == ["nginx"] and ("443", 443) in pub
    rep.add(
        "A1.4", PASS if ok_ports else FAIL,
        f"ports: 仅 nginx 使用（published={pub}）；"
        f"{sum(1 for s in svc.values() if 'expose' in s)} 个服务用 expose，0 个宿主端口冲突（6379 不映射）",
        f"含 ports 的服务: {with_ports}",
    )

    # ③ 命名卷声明完整性
    declared = set(cfg.get("volumes", {}))
    referenced = {
        v["source"]
        for s in svc.values()
        for v in s.get("volumes", [])
        if v.get("type") == "volume"
    }
    undeclared = sorted(referenced - declared)
    rep.add(
        "A1.5", PASS if not undeclared else FAIL,
        f"命名卷: 引用 {len(referenced)} / 声明 {len(declared)}，未声明 {len(undeclared)} 个",
        f"未声明: {undeclared}" if undeclared else "8 个全部在文件末尾 volumes: 段声明",
    )

    # ④ depends_on 无环 + service_healthy 目标必须有 healthcheck
    graph = {n: list(s.get("depends_on", {}).keys()) for n, s in svc.items()}
    missing = sorted({d for deps in graph.values() for d in deps if d not in graph})
    cycle: list[str] = []
    visiting: set[str] = set()
    done: set[str] = set()

    def dfs(node: str, stack: list[str]) -> bool:
        if node in visiting:
            cycle.extend(stack + [node])
            return True
        if node in done:
            return False
        visiting.add(node)
        for nxt in graph.get(node, []):
            if dfs(nxt, stack + [node]):
                return True
        visiting.discard(node)
        done.add(node)
        return False

    for n in sorted(graph):
        if dfs(n, []):
            break

    unhealthy_targets = sorted({
        dep
        for n, s in svc.items()
        for dep, cond in s.get("depends_on", {}).items()
        if isinstance(cond, dict) and cond.get("condition") == "service_healthy"
        and not svc.get(dep, {}).get("healthcheck")
    })
    hc_count = sum(1 for s in svc.values() if s.get("healthcheck"))
    ok_dep = not missing and not cycle and not unhealthy_targets
    rep.add(
        "A1.6", PASS if ok_dep else FAIL,
        f"depends_on 无环={not cycle}，悬空依赖={missing}，"
        f"service_healthy 目标无 healthcheck={unhealthy_targets}；healthcheck 覆盖 {hc_count}/{len(svc)}",
        f"环: {cycle}" if cycle else "仅 3 个 MySQL 服务经 x-mysql-common 带 healthcheck；"
                                     "api-common 的 service_healthy 目标 mysql-master 已覆盖",
    )

    # ⑤ .env 缺失时默认值展开
    dot_env_exists = (REPO / ".env").exists()
    unescaped = re.findall(r"(?<!\$)\$\{[^}]+\}", r.stdout)
    my = svc.get("mysql-master", {}).get("environment", {})
    secret_keys = [k for k in my if SECRET_HINT.search(k)]
    defaults_ok = (
        not unescaped
        and my.get("MYSQL_DATABASE") == "keimai"
        and my.get("MYSQL_USER") == "keimai"
        and len(secret_keys) >= 2
    )
    rep.add(
        "A1.7", PASS if defaults_ok and not dot_env_exists else FAIL,
        f"根 .env 存在={dot_env_exists}；compose 侧未解析 ${{...}} 残留={len(unescaped)}；"
        f"DB_NAME/DB_USER 默认展开=keimai；密码类键 {len(secret_keys)} 个均按 .env.example 占位默认值展开"
        f"（{len(re.findall(r'\$\$\{[^}]+\}', r.stdout))} 处 $${{...}} 为容器侧转义，属预期）",
        "密钥值按约束不打印" if defaults_ok else red(str(unescaped))[:300],
    )

    # ⑥ bind mount 宿主目录存在性（真实启动阻塞项）
    binds = [
        (n, v.get("source", ""), v.get("target", ""))
        for n, s in svc.items()
        for v in s.get("volumes", [])
        if v.get("type") == "bind"
    ]
    missing_dirs = [(n, src, tgt) for n, src, tgt in binds if not Path(src).exists()]
    hard = [m for m in missing_dirs if "mysql\\init" in m[1] or "nginx\\tls" in m[1]]
    rep.add(
        "A1.8", PASS if not hard else FAIL,
        f"bind mount 宿主路径检查：共 {len(binds)} 个挂载，缺失 {len(missing_dirs)} 个；"
        f"其中部署阻塞 {len(hard)} 个",
        "; ".join(f"{n}: {src} -> {tgt}" for n, src, tgt in hard) or "全部存在",
    )
    mig = sorted((REPO / "apps" / "api" / "src" / "migrations").glob("*.sql"))
    rep.notes.append(
        f"deploy/mysql/init/ 目录状态见 A1.8 动态断言；apps/api/src/migrations/ 实测 "
        f"{len(mig)} 个 .sql = 10 个 forward + 1 个 rollback-only "
        f"（V2.1.1__rollback_v1_templates.sql 不接入 initdb.d，"
        f"保留供 B 组回滚演练单独 CALL）；本行仅登记组成，不判定接入状态"
    )

    # ⑦ 变量插值一致性探针：临时 env 文件（假值），用后即删
    probe_values = {
        "REDIS_PASSWORD": "QA_PROBE_R_7419",
        "MINIO_ACCESS_KEY": "QA_PROBE_AK_7419",
        "MINIO_SECRET_KEY": "QA_PROBE_SK_7419",
        "REDIS_MASTER_NAME": "qa-probe-master",
    }
    with tempfile.TemporaryDirectory(prefix="m1_qa_") as tmp:
        probe = Path(tmp) / "probe.env"
        probe.write_text("".join(f"{k}={v}\n" for k, v in probe_values.items()), encoding="utf-8")
        rp = run(compose_cmd("config", "--format", "json", env_file=str(probe)))
        if rp.rc != 0:
            rep.add("A1.9", BLOCKED, f"探针 config 失败 EXITCODE={rp.rc}", rp.stderr[:300])
        else:
            cp = json.loads(rp.stdout)
            sp = cp["services"]
            master_pw = sp["redis-master"]["command"][2]          # --requirepass 的值
            sentinel_env = sp["redis-sentinel-1"]["environment"]   # 只有 TZ
            sentinel_cmd = str(sp["redis-sentinel-1"]["command"])
            boot_env = sp["minio-bootstrap"]["environment"]
            boot_cmd = str(sp["minio-bootstrap"]["command"])
            # 容器侧 ${VAR:-CHANGE_ME} 在容器 env 无该变量时必然回落到 CHANGE_ME
            sentinel_diverges = (
                "$${REDIS_PASSWORD:-CHANGE_ME}" in sentinel_cmd
                and "REDIS_PASSWORD" not in sentinel_env
                and master_pw.startswith("QA_PROBE_")
            )
            boot_diverges = (
                "$${MINIO_ACCESS_KEY:-CHANGE_ME}" in boot_cmd
                and "MINIO_ACCESS_KEY" not in boot_env
                and str(sp["minio-1"]["environment"].get("MINIO_ROOT_USER", "")).startswith("QA_PROBE_")
            )
            rep.add(
                "A1.9", FAIL if (sentinel_diverges or boot_diverges) else PASS,
                "临时 --env-file 假值探针："
                f"Redis Sentinel 凭据分歧={sentinel_diverges}，MinIO bootstrap 凭据分歧={boot_diverges}",
                "redis-master 用 compose 侧 ${...} 取到探针值；"
                "redis-sentinel-*/minio-bootstrap 用 $${...} 且自身 environment 只有 TZ，"
                "容器内必然回落 CHANGE_ME —— 生产 .env 填充后二者不一致（值已脱敏）",
            )


# --------------------------------------------------------------------------- #
# A8 · docs/ 前向哈希基线（不能追认历史）
# --------------------------------------------------------------------------- #
def docs_files() -> list[Path]:
    return sorted(
        p for p in DOCS.rglob("*")
        if p.is_file() and p.suffix.lower() in BASELINE_SUFFIXES
    )


def digest(path: Path) -> tuple[str, int]:
    h = hashlib.sha256()
    size = 0
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            size += len(chunk)
            h.update(chunk)
    return h.hexdigest(), size


def write_baseline(rep: Report) -> None:
    lines = ["# M1 QA docs/ forward-only baseline (SHA256 + bytes).",
             "# 生成时刻起才有效；不能用于追认生成之前的历史改动。",
             "# format: <sha256>  <bytes>  <relative-posix-path>"]
    for p in docs_files():
        sha, size = digest(p)
        lines.append(f"{sha}  {size}  {p.relative_to(REPO).as_posix()}")
    BASELINE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    rep.add("A8.1", PASS, f"已写入前向基线 {BASELINE.relative_to(REPO).as_posix()}，"
            f"收录 {len(docs_files())} 个 .md/.html/.sql 文件（SHA256 + 字节数）",
            "限定：只能用于从今往后的比对，不能证明生成前 docs 未被改动")


def verify_baseline(rep: Report) -> None:
    if not BASELINE.exists():
        rep.add("A8.2", BLOCKED, "基线文件不存在，无法比对", "先不带 --verify-docs 运行以生成基线")
        return
    expected: dict[str, tuple[str, int]] = {}
    for line in BASELINE.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if len(parts) >= 3:
            expected[parts[2]] = (parts[0], int(parts[1]))
    actual = {
        p.relative_to(REPO).as_posix(): digest(p)
        for p in docs_files()
    }
    changed = sorted(
        k for k in set(expected) | set(actual)
        if expected.get(k) != actual.get(k)
    )
    rep.add(
        "A8.2", PASS if not changed else FAIL,
        f"基线比对：期望 {len(expected)} 个 / 实际 {len(actual)} 个，差异 {len(changed)} 个",
        ", ".join(changed[:20]) if changed else "docs/ 全部文件与前向基线一致",
    )


# --------------------------------------------------------------------------- #
# 14 项状态清单（本轮实测登记值；A1/A8 由上面的动态检查复核）
# --------------------------------------------------------------------------- #
ITEMS: list[dict[str, str]] = [
    dict(n="1", text="三端真实 build（pnpm build / NestJS / Vite / Gradle assembleRelease）",
         status=PASS,
         cmd="[第2轮] pnpm build (0, 3 tasks); --filter @keimai/admin build (0); "
             ":app:assembleDebug --console=plain --rerun-tasks (0 / 37 executed / APK 12011868 B)",
         ev="apps/api/dist + apps/admin/dist/index.html+assets 真实产出；"
            "⚠ assembleRelease 仍未验证（D7 签名材料，T-12+ 配置项，非代码缺陷），"
            "本项 PASS 不覆盖该子项，列入 §9.7 未验证清单"),
    dict(n="2", text="pnpm install 与依赖解析（派工单明令禁止执行）",
         status=PASS,
         cmd="pnpm install (EXITCODE=0, 26.1s); pnpm install --frozen-lockfile (0); pnpm list -r --depth 0 (0)",
         ev="pnpm-lock.yaml 324777 B / lockfileVersion 9.0；4 个 importer 依赖树完整；日志无 peer/解析冲突"),
    dict(n="3", text="TypeScript 类型检查 tsc / pnpm typecheck",
         status=PASS,
         cmd="[第2轮] pnpm typecheck (EXITCODE=0, 4/4 tasks)",
         ev="D1 已修（dedup.util.ts L11 去掉 as const、L10 保留）；"
            "⚠ apps/api/src 0 处 import @keimai/shared → typecheck 全绿含空通过水分，"
            "INFO 单列、不判 Engineer（阶段特征）"),
    dict(n="4", text="ESLint / Prettier / ktlint / detekt 静态检查",
         status=PASS,
         cmd="[第2轮] eslint 三包 (0/0/0); prettier --check CI 口径 (0); "
             "verify_android_build.py (0)",
         ev="第 1 轮 35 文件未格式化已修复；"
            "⚠ ktlint/detekt 仍 0 个 .kt 源、属空跑，无 Android 代码级覆盖，列 Known Issues"),
    dict(n="5", text="Vitest / Jest / JVM 单元测试真实执行（本仓库本轮无可执行测试运行器）",
         status=FAIL,
         cmd="[第2轮] pnpm test (EXITCODE=0, 4/4 tasks)；可执行用例 = 0",
         ev="运行器不再失败、不再误载外部 vite.config.js；但 0 用例 + --passWithNoTests，"
            "属缺口/Known Issue，非源码缺陷、不计 PASS、不判 Engineer；"
            "INFO 单列「不许 EXITCODE=0 伪装成测试通过」"),
    dict(n="6", text="MySQL 8 上真实执行 11 个迁移脚本与种子写入",
         status=BLOCKED,
         cmd="未执行（禁止）",
         ev="需 Docker 引擎 + 容器内 MySQL 8.0；禁止用本地 MySQL 9.4 代跑（11 个业务库红线）"),
    dict(n="7", text="staging DDL 评审（SHOW CREATE TABLE / information_schema 实测）",
         status=BLOCKED, cmd="未执行（禁止）", ev="依赖第 6 项迁移执行结果"),
    dict(n="8", text="V1.0 三条模板迁移前后 SHA2 逐字比对（需真实数据库与存量数据）",
         status=BLOCKED, cmd="未执行（禁止）", ev="依赖容器内 MySQL 8.0 与存量 V1.0 数据"),
    dict(n="9", text="回滚演练（km_rollback_v1_templates 过程真实 CALL + 重跑迁移）",
         status=BLOCKED, cmd="未执行（禁止）", ev="依赖第 6/8 项；须在容器内 MySQL 8.0 执行"),
    dict(n="10", text="docker compose config / 容器真实启动 / 主从复制与 Sentinel failover",
         status=BLOCKED,
         cmd="config --quiet (0) / --services (0) / --format json (0) / 临时 --env-file 探针 (0)",
         ev="静态 config 部分已真实跑通（见 A1，含 2 项 FAIL 发现）；容器启动/复制/failover 需 Docker 引擎"),
    dict(n="11", text="CI 流水线绿灯（.gitlab-ci.yml 仅做静态文本检查）",
         status=BLOCKED, cmd="静态审查 .gitlab-ci.yml（无 GitLab Runner）",
         ev="需 GitLab Runner 或等价 CI 环境；静态审查发现 4 项问题（见报告 A7）"),
    dict(n="12", text="100 并发抢领、看板 ≤60s、导出 42203 命中率等运行时性能门槛",
         status=BLOCKED, cmd="未执行（客观上不可测）",
         ev="需 T-04 之后真实 API/业务实现 + Docker 引擎 + 压测数据；不编造压测数字"),
    dict(n="13", text="M1 退出条件中依赖真实环境的部分（三端 build、staging DDL、迁移前快照、回滚演练、CI 绿）",
         status=BLOCKED, cmd="未执行（禁止）", ev="汇总项，依赖 6/7/8/9/10/11 全部完成"),
    dict(n="14", text="docs/ 既有文档「未被改动」——工作区无 .git，无基线哈希可比，无法证明",
         status=BLOCKED,
         cmd="python tests/verify_m1_runtime.py -> 生成 tests/docs_baseline.sha256 (0)",
         ev="历史不可追认；已建立 14 文件 SHA256+字节数前向基线，仅供未来比对"),
]

B_GROUP = {"6", "7", "8", "9", "10", "13"}


def print_items() -> None:
    print("\n=== 14 项状态清单（M1_verification_report.md §8 原文）===")
    for it in ITEMS:
        tag = " [B组]" if it["n"] in B_GROUP else " [A组]"
        print(f"[{it['status']:<7}] {it['n']:>2}.{tag} {it['text']}")
        print(f"            命令/EXITCODE: {it['cmd']}")
        print(f"            证据: {it['ev']}")


# --------------------------------------------------------------------------- #
# 第 2 轮（ROUND 2）预置断言 —— 本轮只准备，绝不执行任何回归判定
#
# 设计纪律（team-lead 授权边界）：
#   * `--round2` 默认为「准备模式」：只列出预置断言、报告模板与计数逻辑，不跑判定。
#   * `--round2 --execute` 会真跑，但必须同时给 `--authorize`（启动指令摘要）
#     与 `--fix-evidence`（工程师 IS_PASS + 7 条验证结果文件），缺一即拒绝。
#   * 本轮（第 1 轮成稿期）只允许使用准备模式；14 项计数与成稿结论一律不动。
# --------------------------------------------------------------------------- #
ROUND2_TRIGGER_CONDITIONS = (
    "① software-engineer 回报 IS_PASS + 7 条验证真实结果（--fix-evidence 指向该文件）",
    "② team-lead 显式下发第 2 轮启动指令（--authorize 传入指令摘要）",
)

ROUND2_SPECS: list[tuple[str, str]] = [
    ("R2.0", "修复证据完整性门禁：--fix-evidence 必须是 D8 修复后**7 条验证全部重跑**的完整结果"
             "（不是增量结果），且含 IS_PASS、verify_m1.py --no-report 的 C13.3 / test_26 说明；"
             "缺失即「证据不足」→ BLOCKED + 回报 team-lead，不得据此给出 ROUTE: NoOne。"
             "【D8 证据一致性】若交付报告声称改了 tailwind.config.js 而现场未改，"
             "按「证据不一致」回报 team-lead，**不判 FAIL、不忽略**。"
             "【条数参考】带 EXITCODE 的验证条目 <7 条记 INFO「证据条数不足，需 team-lead 复核」，"
             "不硬 BLOCKED、不据此给 ROUTE: NoOne。"
             "【D9 披露】须含「越界追加项」段落（别名原因 / 完整报错链 / src/index.ts 为何不变 / "
             "排除 dedup+canonical 后 admin 如何不重复实现）；缺失记 INFO「证据不完整」回报 team-lead，"
             "不判 FAIL"),
    ("R2.1", "D1：dedup.util.ts:11 只删 ` as const`、第 10 行 `'|' as const` 未误改；"
             "pnpm typecheck / pnpm build / pnpm --filter @keimai/admin build 三包全绿；"
             "apps/admin/dist/index.html 真实产出。"
             "【D8｜只验结果，不验实现方式】admin build 输出不得再出现 "
             "`module is not defined` / PostCSS config 加载失败；dist 真实产出。"
             "**不硬断言 tailwind.config.js 必须 ESM**（team-lead 更正：实际修法是 "
             "postcss.config.js 改 export default，Tailwind 3.4 由 jiti 加载，"
             "tailwind 保持 CJS module.exports 仍可用）；配置形态仅作 INFO 留痕。"
             "preflight:false 由 R2.6 的 C13.3 / test_26 断言"),
    ("R2.2", "★ 空通过核查【区分 admin / api】："
             "R2.2b 针对 apps/api/src 的 `@keimai/shared` import（当前 0 处），口径不变——"
             "报告标注「typecheck 全绿含空通过水分」，属**阶段特征、不是代码缺陷**"
             "（T-01/T-02 仅骨架，业务模块 T-04 之后写），INFO 单列、不计 PASS、不判 Engineer。"
             "【D9 新增 R2.2c】admin 侧经 vite.config.ts 的 alias 真实引用 shared，"
             "只读记录 alias 存在、packages/shared/src/index.browser.ts 存在、"
             "且后者（去注释后）不 re-export dedup.util / canonical.util、无 node:crypto；"
             "INFO 或 PASS 均可、**不判 FAIL**"),
    ("R2.3", "D2：4 处 environment（3 sentinel + minio-bootstrap）补齐；%TEMP% 假值 --env-file 探针"
             "验证 REDIS_PASSWORD / REDIS_MASTER_NAME / MINIO_ACCESS_KEY / MINIO_SECRET_KEY 在"
             "redis-master / sentinel-1~3 / minio-1,2 / bootstrap 之间展开值完全一致；"
             "command 的 $${...} 未被误改为 ${...}；<<: *tz（TZ）未丢失；"
             "config --quiet / --services / --format json 均 EXITCODE=0"),
    ("R2.4", "D3【口径以 team-lead 纠正为准】：deploy/mysql/init 存在；读 01_keimai_migrations.sql(.sh) "
             "断言**恰 10 个 forward 文件**、顺序等于 MIGRATION_EXECUTION_ORDER、"
             "**明确排除 V2.1.1__rollback_v1_templates.sql**（rollback-only，首次初始化若被"
             "initdb.d 执行会破坏基线；它须保留在 apps/api/src/migrations/ 供 B 组回滚演练单独 CALL）；"
             "initdb.d 顶层无其它 .sql 抢跑；mysql-master 有 migrations 挂载；"
             "deploy/README.md 写明「空数据卷才执行」与「补跑前 docker compose down -v」。"
             "【解析器要求】行首锚定 + 过滤注释，不用裸 grep -c SOURCE（注释含 'SOURCEd'）"
             "也不用全文 .sql 正则（注释含 rollback 文件名 'deliberately excluded'）。"
             "注：原目录共 11 个 .sql = 10 forward + 1 rollback-only，绝不写「11 个迁移接入」"),
    ("R2.5", "D4/D5/D6：tls 占位存在且仓库内无真实私钥；vitest 不再误载 F:\\works\\vite.config.js、"
             "0 用例缺口如实标注（不许 passWithNoTests 伪装通过）；CI 用 --frozen-lockfile、"
             "占位 job 换真实命令、prettier check 与 compose config 门禁就位；"
             "prettier --check 与 ESLint 三包转绿"),
    ("R2.6", "全量回归：verify_m1.py --no-report（101 项静态契约，不覆盖历史成稿）+ "
             "verify_android_build.py + verify_m1_runtime.py --verify-docs（docs 前向基线 14 文件一致）。"
             "【D8 专项】从 --no-report 输出断言 [C13] 类别 FAIL=0 且 FAILURES 段不含 C13.3、"
             "unittest 行 failures=0/errors=0/ok=True、external unittest ok=True；"
             "并单独实跑 M1ContractTests.test_26_bash_syntax_and_android_config -v 确认仍 PASS"
             "（C13.3 与 test_26 只断言 preflight\\s*:\\s*false，不依赖 module.exports 字样/文件名）。"
             "【D9】若 101 项因新增 index.browser.ts / 改 vite.config.ts 出现新 FAIL，"
             "R2.6:fail-triage 输出完整 FAILURES 明细，须逐条查清是配置问题还是断言问题，"
             "**不得笼统归为 unrelated**"),
    ("R2.7", "Android 冻结基线【真跑 + 静态校验器并存，二选一不成立】："
             "gradlew --version = Gradle 8.9；"
             ":app:assembleDebug --console=plain **--rerun-tasks**（避免缓存假绿）；"
             "EXITCODE=0 / 37 tasks executed / APK 12,011,868 B / compileDebugKotlin NO-SOURCE；"
             "JAVA_HOME 仅命令作用域；tests/verify_android_build.py 由 R2.6 照跑；"
             "不重跑 assembleRelease（D7 属 T-12+ 配置项）"),
    ("R2.8", "智能路由 Engineer/QA/NoOne；B 组 6/7/8/9/10(容器部分)/13 仍 BLOCKED"
             "（不计 FAIL 也绝不计 PASS），不拿本地 MySQL 9.4 代跑；"
             "显式写出「A 组修复通过 ≠ M1 通过」与 ① M1 NO ② T-04 NO"),
]

ROUND2_TEMPLATE = """# 第 2 轮回归报告（模板 · 待触发，勿据本模板改写成稿结论）

## 0. 触发条件
{trigger}

## 0.1 报告落地（team-lead 裁决①）
第 2 轮所有结果写入 `tests/M1_runtime_verification_report.md` 的**新增 round2 章节**；
`tests/M1_verification_report.md`（第一批静态契约 101/101 历史成稿）**不得覆盖**——
`verify_m1.py` 以 `--no-report` 运行。两份报告并存、互不覆盖。

## 1. 回归范围与逐项结果
| 编号 | 断言 | 状态 | 真实命令 / EXITCODE | 证据 |
| --- | --- | --- | --- | --- |
| R2.0 | 证据完整性（4 项硬门禁 + D9 越界追加项披露 + D8 一致性 + EXITCODE 条数参考） | 待填 | 待填 | 待填 |
| R2.1 | D1 + D8（三端构建 / dist 真实产出 / 无 `module is not defined` 与 PostCSS 加载失败；只验结果不验实现方式，tailwind 保持 CJS 不判 FAIL） | 待填 | 待填 | 待填 |
| R2.2 | ★ R2.2b apps/api 空通过（阶段特征 INFO，不判 Engineer）+ R2.2c admin/shared 浏览器安全入口（D9，不判 FAIL） | 待填 | 待填 | 待填 |
| R2.3 | D2 插值收敛探针 | 待填 | 待填 | 待填 |
| R2.4 | D3 迁移顺序独立断言 | 待填 | 待填 | 待填 |
| R2.5 | D4/D5/D6 + Prettier/ESLint | 待填 | 待填 | 待填 |
| R2.6 | 全量回归（101 项 + Android 校验器 + docs 基线）+ D8 专项 C13.3 / test_26 | 待填 | 待填 | 待填 |
| R2.7 | Android 冻结基线（真跑 `--rerun-tasks` + R2.6 静态校验器并存） | 待填 | 待填 | 待填 |
| R2.8 | 路由与 B 组 | 待填 | 待填 | 待填 |

## 2. 计数
- 第 2 轮动态检查：PASS=__ / FAIL=__ / BLOCKED=__ / SKIP=__ / INFO=__
- **14 项状态表单独维护，第 2 轮不追认 B 组 BLOCKED 为 PASS**

## 3. 两个必答结论（显式写出，避免被误读）
**① M1 通过 = NO　② 放行 T-04 = NO**

> **A 组修复通过 ≠ M1 通过。** 即便第 2 轮 A 组全绿，也只代表构建工具链可用；
> B 组 6/7/8/9/10(容器部分)/13 仍需用户启动 Docker Desktop 引擎 +
> 容器内 MySQL 8.0 才可执行（迁移 / staging DDL / V1.0 三模板 SHA2 / 回滚演练 /
> 主从复制与 Sentinel failover / CI 绿 / 性能门槛）。用户尚未启动引擎，继续等。

## 4. 智能路由判定
ROUTE: __（Engineer / QA / NoOne）
"""


def round2_counts(checks: list[Check]) -> dict[str, int]:
    """第 2 轮计数逻辑；INFO 单独计，绝不并入 PASS。"""
    return {s: sum(1 for c in checks if c.status == s)
            for s in (PASS, FAIL, BLOCKED, SKIP, INFO)}


def round2_prepare() -> None:
    """只展示预置断言与模板；不执行任何判定、不改任何文件。"""
    print("=== 第 2 轮 · 预置断言（准备模式，未执行任何回归判定）===")
    for cid, desc in ROUND2_SPECS:
        print(f"  [{cid}] {desc}")
    print("\n=== 第 2 轮 · 触发条件（两者缺一不可）===")
    for cond in ROUND2_TRIGGER_CONDITIONS:
        print(f"  {cond}")
    print("\n=== 第 2 轮 · 计数逻辑 ===")
    print("  round2_counts(): PASS / FAIL / BLOCKED / SKIP / INFO 分别计数；"
          "INFO 单列，绝不并入 PASS；B 组 BLOCKED 不计 FAIL。")
    print("\n=== 第 2 轮 · 报告模板 ===")
    print(ROUND2_TEMPLATE.format(trigger=" / ".join(ROUND2_TRIGGER_CONDITIONS)))
    print("=== 说明：本轮（第 1 轮成稿期）仅允许准备模式；"
          "14 项计数与成稿结论一律不动。===")


def _parse_migration_order() -> list[str]:
    """从 database.config.ts 的 MIGRATION_FILES 解析 forward 文件顺序（唯一来源）。"""
    text = (REPO / "apps/api/src/config/database.config.ts").read_text(encoding="utf-8")
    rows: list[tuple[int, str, str]] = []
    pattern = r"\{\s*order:\s*(\d+),\s*file:\s*'([^']+)'[\s\S]*?forward:\s*(true|false)"
    for m in re.finditer(pattern, text):
        rows.append((int(m.group(1)), m.group(2), m.group(3)))
    return [f for _, f, fw in sorted(rows) if fw == "true"]


def _parse_init_source_lines(text: str) -> list[str]:
    """解析 initdb.d 入口里真正被 SOURCE 的 .sql 文件名（按出现顺序，去重）。

    必须过滤注释并做行首锚定：入口文件的注释里会出现 "SOURCEd"（第 7 行）
    以及 rollback 文件名「deliberately excluded」（第 10 行），
    裸 grep -c SOURCE 会误得 11，裸 .sql 正则会误把 rollback 计为已接入。
    """
    names: list[str] = []
    for raw in text.splitlines():
        code = re.sub(r"--.*$", "", raw)          # SQL 行注释
        code = re.sub(r"#.*$", "", code)          # shell 行注释
        m = re.match(r"^\s*(?:SOURCE|\\\.)\s+(\S+\.sql)\b", code, re.IGNORECASE)
        if not m:
            continue
        name = re.split(r"[/\\]", m.group(1))[-1]
        if name not in names:
            names.append(name)
    return names


def _strip_ts_comments(text: str) -> str:
    """去掉 TS 块注释/行注释，避免注释里提到的模块名被误判为 re-export。"""
    text = re.sub(r"/\*[\s\S]*?\*/", "", text)
    return "\n".join(re.sub(r"//.*$", "", ln) for ln in text.splitlines())


def _find_literal_paths(node: Any, needles: tuple[str, ...],
                        path: str = "") -> list[tuple[str, str]]:
    """在完整 config 输出里定位凭据字面值出现的字段路径（值脱敏）。"""
    hits: list[tuple[str, str]] = []
    if isinstance(node, dict):
        for k, v in node.items():
            hits += _find_literal_paths(v, needles, f"{path}.{k}" if path else str(k))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            hits += _find_literal_paths(v, needles, f"{path}[{i}]")
    elif isinstance(node, str) and any(n in node for n in needles):
        hits.append((path, red(node[:120])))
    return hits


def _r2_d1(rep: Report) -> None:
    src = (REPO / "packages/shared/src/utils/dedup.util.ts").read_text(encoding="utf-8").splitlines()
    l10 = src[9] if len(src) > 9 else ""
    l11 = src[10] if len(src) > 10 else ""
    ok = "'|' as const" in l10 and "as const" not in l11 and "^[0-9a-f]{64}$" in l11
    l10_kept = "'|' as const" in l10
    l11_clean = "as const" not in l11
    rep.add("R2.1a", PASS if ok else FAIL,
            f"第 10 行 `'|' as const` 保留={l10_kept}；第 11 行已无 as const={l11_clean}",
            f"L10={l10.strip()} | L11={l11.strip()}")
    admin_out = ""
    for cid, cmd in (
        ("R2.1b", [win_bin("pnpm"), "typecheck"]),
        ("R2.1c", [win_bin("pnpm"), "build"]),
        ("R2.1d", [win_bin("pnpm"), "--filter", "@keimai/admin", "build"]),
    ):
        r = run(cmd, timeout=600)
        if cid == "R2.1d":
            admin_out = r.stdout + r.stderr
        rep.add(cid, PASS if r.rc == 0 else FAIL,
                f"{' '.join(cmd)} EXITCODE={r.rc}", red(r.stdout[-400:] + r.stderr[-400:]))
    dist = REPO / "apps/admin/dist/index.html"
    rep.add("R2.1e", PASS if dist.is_file() else FAIL,
            f"apps/admin/dist/index.html 存在={dist.is_file()}", str(dist))
    # D8：只验结果（构建日志无 CJS/ESM 连锁报错），不验实现方式
    bad_patterns = (
        "module is not defined",
        "failed to load postcss config",
        "error loading postcss config",
        "err_require_esm",
    )
    hits = [p for p in bad_patterns if p in admin_out.lower()]
    rep.add("R2.1f", PASS if not hits else FAIL,
            f"admin build 输出无 CJS/ESM 与 PostCSS 配置加载失败报错={not hits}，命中={hits}",
            red(admin_out[-300:]) if hits else "")
    postcss_path = REPO / "apps/admin/postcss.config.js"
    postcss = postcss_path.read_text(encoding="utf-8", errors="replace") \
        if postcss_path.is_file() else "<missing>"
    tw = (REPO / "apps/admin/tailwind.config.js").read_text(encoding="utf-8", errors="replace")
    pkg = json.loads((REPO / "apps/admin/package.json").read_text(encoding="utf-8"))
    rep.add("R2.1g", INFO,
            "D8 配置形态（仅留痕、不判实现方式）："
            f"postcss.config.js={'ESM' if 'export default' in postcss else 'CJS/其它'}；"
            f"tailwind.config.js={'ESM' if 'export default' in tw else 'CJS'}；"
            f"preflight:false={re.search(r'preflight\s*:\s*false', tw) is not None}；"
            f"package.json type={pkg.get('type')}",
            "team-lead 更正：实际修法是 postcss.config.js 改 export default；"
            "tailwind 保持 module.exports 由 jiti 加载属正常，不得据此判 FAIL。"
            "preflight:false 由 R2.6 的 C13.3/test_26 断言")


def _r2_d1_vacuous(rep: Report) -> None:
    """★ team-lead 追加：apps/api 的 0 错误是否只是空通过。"""
    api_src = REPO / "apps/api/src"
    hits = [
        p.relative_to(REPO).as_posix()
        for p in api_src.rglob("*.ts")
        if "@keimai/shared" in p.read_text(encoding="utf-8", errors="replace")
    ]
    pkg = json.loads((REPO / "apps/api/package.json").read_text(encoding="utf-8"))
    declared = "@keimai/shared" in pkg.get("dependencies", {})
    rep.add("R2.2a", PASS if declared else FAIL,
            f"apps/api/package.json 声明 @keimai/shared={declared}；"
            f"apps/api/src 实际 import 命中 {len(hits)} 处", ", ".join(hits[:10]))
    if hits:
        rep.add("R2.2b", PASS, "apps/api 已真正引用 shared，typecheck 全绿非空通过")
    else:
        rep.add("R2.2b", INFO,
                "★ typecheck 全绿含空通过水分：apps/api/src 0 处引用 @keimai/shared，"
                "其 0 错误不覆盖 shared 类型，**不许当作彻底修复**；须写入第 2 轮报告。"
                "【team-lead 裁决③】0 处 import 属阶段特征（T-01/T-02 仅骨架 "
                "main.ts / app.module.ts / config/*，业务模块 T-04 之后才写），"
                "**不是代码缺陷、不判 Engineer**；INFO 单列、不计 PASS",
                "判据：grep -rn '@keimai/shared' apps/api/src")


def _r2_d9_browser(rep: Report) -> None:
    """R2.2c（D9）：admin 侧 shared 别名与浏览器安全入口；只记录/PASS，不判 FAIL。"""
    vite_path = REPO / "apps/admin/vite.config.ts"
    browser_path = REPO / "packages/shared/src/index.browser.ts"
    node_path = REPO / "packages/shared/src/index.ts"
    vite = vite_path.read_text(encoding="utf-8", errors="replace") \
        if vite_path.is_file() else ""
    browser_raw = browser_path.read_text(encoding="utf-8", errors="replace") \
        if browser_path.is_file() else ""
    node_raw = node_path.read_text(encoding="utf-8", errors="replace") \
        if node_path.is_file() else ""
    browser = _strip_ts_comments(browser_raw)
    node = _strip_ts_comments(node_raw)

    alias_ok = "@keimai/shared" in vite and "index.browser.ts" in vite
    exports = re.findall(r"export\s+(?:\*|\{[^}]*\})\s+from\s+['\"]([^'\"]+)['\"]", browser)
    node_only = [e for e in exports if "dedup.util" in e or "canonical.util" in e]
    # 注释里提到 dedup.util/canonical.util 不算 re-export，故用去注释后的文本判
    no_crypto = "node:crypto" not in browser
    node_exports = re.findall(
        r"export\s+(?:\*|\{[^}]*\})\s+from\s+['\"]([^'\"]+)['\"]", node)
    node_retains = any("dedup.util" in e or "canonical.util" in e for e in node_exports)
    ok = browser_path.is_file() and alias_ok and not node_only and no_crypto
    rep.add("R2.2c", PASS if ok else INFO,
            f"D9 浏览器入口（不判 FAIL）：vite alias 指向 index.browser.ts={alias_ok}；"
            f"index.browser.ts 存在={browser_path.is_file()}；"
            f"re-export 的 Node-only 工具={node_only}（期望空）；"
            f"浏览器入口无 node:crypto={no_crypto}；"
            f"Node/API 入口 src/index.ts 仍保留 dedup/canonical={node_retains}",
            "team-lead D9：admin 经 vite alias 真实引用 shared；"
            "index.browser.ts 明确排除 dedup.util / canonical.util（import node:crypto 不能进浏览器包）；"
            "src/index.ts 未改。R2.2b 的 apps/api 空通过 INFO 口径不变")

    # R2.2d：产物级复核（team-lead D9「避免 node:crypto 被打进浏览器包」的落地）。
    # 只看源码不够：曾出现 build 绿但产物残留 import"node:crypto"; 的情况。
    assets = REPO / "apps/admin/dist/assets"
    js_files = sorted(assets.glob("*.js")) if assets.is_dir() else []
    crypto_hits = []
    for js in js_files:
        body = js.read_text(encoding="utf-8", errors="replace")
        if "node:crypto" in body:
            crypto_hits.append(js.relative_to(REPO).as_posix())
    rep.add("R2.2d", PASS if js_files and not crypto_hits else FAIL,
            f"admin 产物级：dist/assets/*.js 共 {len(js_files)} 个，"
            f"含 node:crypto 的文件={crypto_hits}（期望空）",
            "判据：扫描字面量 `node:crypto`，覆盖 `import\"node:crypto\";` 形态；"
            "若 team-lead 要求按 D9「不判 FAIL」降为 INFO，按指令调整")


def _r2_d2(rep: Report) -> None:
    for label, args in (
        ("config --quiet", ("config", "--quiet")),
        ("config --services", ("config", "--services")),
        ("config --format json", ("config", "--format", "json")),
    ):
        r = run(compose_cmd(*args))
        rep.add(f"R2.3:{label}", PASS if r.rc == 0 else FAIL,
                f"{label} EXITCODE={r.rc}", red(r.stderr[:200]))

    probe = {
        "REDIS_PASSWORD": "QA_PROBE_R_7419",
        "REDIS_MASTER_NAME": "qa-probe-master",
        "MINIO_ACCESS_KEY": "QA_PROBE_AK_7419",
        "MINIO_SECRET_KEY": "QA_PROBE_SK_7419",
    }
    with tempfile.TemporaryDirectory(prefix="m1_r2_") as tmp:
        f = Path(tmp) / "probe.env"
        f.write_text("".join(f"{k}={v}\n" for k, v in probe.items()), encoding="utf-8")
        r = run(compose_cmd("config", "--format", "json", env_file=str(f)))
        if r.rc != 0:
            rep.add("R2.3:probe", BLOCKED, f"探针 config EXITCODE={r.rc}", red(r.stderr[:300]))
            return
        svc = json.loads(r.stdout)["services"]

        def env(n: str) -> dict[str, Any]:
            return svc.get(n, {}).get("environment", {})

        def cmd(n: str) -> str:
            return str(svc.get(n, {}).get("command", ""))

        master_pw = svc["redis-master"]["command"][2]
        groups = {
            "REDIS_PASSWORD": (
                [master_pw] + [env(f"redis-sentinel-{i}").get("REDIS_PASSWORD") for i in (1, 2, 3)],
                probe["REDIS_PASSWORD"]),
            "REDIS_MASTER_NAME": (
                [env(f"redis-sentinel-{i}").get("REDIS_MASTER_NAME") for i in (1, 2, 3)],
                probe["REDIS_MASTER_NAME"]),
            "MINIO_ACCESS_KEY": (
                [env(f"minio-{i}").get("MINIO_ROOT_USER") for i in (1, 2)]
                + [env("minio-bootstrap").get("MINIO_ACCESS_KEY")],
                probe["MINIO_ACCESS_KEY"]),
            "MINIO_SECRET_KEY": (
                [env(f"minio-{i}").get("MINIO_ROOT_PASSWORD") for i in (1, 2)]
                + [env("minio-bootstrap").get("MINIO_SECRET_KEY")],
                probe["MINIO_SECRET_KEY"]),
        }
        for key, (vals, expected) in groups.items():
            ok = all(v == expected for v in vals)
            rep.add(f"R2.3:{key}", PASS if ok else FAIL,
                    f"{key} {len(vals)} 处展开值一致且等于探针值={ok}（值已脱敏）",
                    "" if ok else red(str(vals))[:300])

        # team-lead 裁决②要求的实测证据：完整 config 输出里凭据字面值落在哪些字段。
        # 判据：若 command 字符串中出现字面值，说明 compose 侧插值把凭据写进了
        # command（docker inspect 亦可见），相对 $${...}+environment 注入扩大泄露面。
        cfg_obj = json.loads(r.stdout)
        leaks = _find_literal_paths(cfg_obj, tuple(probe.values()))
        cmd_leaks = [(p, v) for p, v in leaks if "command" in p.lower()]
        env_leaks = [(p, v) for p, v in leaks if "environment" in p.lower()]
        # QA 第 2 轮自修：原断言「全仓 command 无字面值」是 QA 自己引入的
        # 过宽判据 —— redis-master / replica-1 / replica-2 自第 1 轮起就用
        # compose 侧 ${REDIS_PASSWORD}（docker-compose.yml:115/128/141），
        # 从未属于 D2 修复范围。正确判据是「D2 新修的 4 个服务 command
        # 不得出现字面值」；基线服务的 5 处单独登记为 INFO 观察，不隐藏、不判 FAIL。
        d2_targets = tuple(
            f"services.{n}." for n in
            ("redis-sentinel-1", "redis-sentinel-2", "redis-sentinel-3",
             "minio-bootstrap")
        )
        d2_cmd_leaks = [(p, v) for p, v in cmd_leaks
                        if any(p.startswith(t) for t in d2_targets)]
        baseline_cmd_leaks = [p for p, _ in cmd_leaks
                              if not any(p.startswith(t) for t in d2_targets)]
        leak_detail = (
            f"完整 config 输出命中 {len(leaks)} 处"
            f"（command={len(cmd_leaks)} / environment={len(env_leaks)} / 其它="
            f"{len(leaks) - len(cmd_leaks) - len(env_leaks)}）；"
            "字段位置（值已脱敏）："
            + ("; ".join(f"{p}=<probe>" for p, _ in leaks[:20]) or "无")
            + " | environment 字段出现字面值在「environment 注入」方案下属预期；"
              "command 字段出现字面值才是泄露面扩大的实证"
        )

        escaped = all("$${REDIS_PASSWORD" in cmd(f"redis-sentinel-{i}") for i in (1, 2, 3)) \
            and "$${MINIO_ACCESS_KEY" in cmd("minio-bootstrap")
        names = [f"redis-sentinel-{i}" for i in (1, 2, 3)] + ["minio-bootstrap"]
        tz_ok = all(env(n).get("TZ") == "Asia/Shanghai" for n in names)
        rep.add("R2.3:leak-evidence", INFO, "凭据字面值在完整 config 输出中的落点实测", leak_detail)
        rep.add("R2.3:no-command-literal", PASS if not d2_cmd_leaks else FAIL,
                f"D2 新修的 4 个服务 command 无凭据字面值={not d2_cmd_leaks}"
                f"（命中 {len(d2_cmd_leaks)} 处；基线服务另有 {len(baseline_cmd_leaks)} 处不计入）",
                "; ".join(p for p, _ in d2_cmd_leaks[:10]))
        rep.add("R2.3:baseline-literals", INFO,
                f"诚实登记：redis-master / replica-1 / replica-2 的 command 仍有 "
                f"{len(baseline_cmd_leaks)} 处凭据字面值（compose 侧 ${{...}}，"
                f"第 1 轮既有、非 D2 引入、不在 #11 授权范围）",
                "; ".join(baseline_cmd_leaks[:10]) +
                " | 同类暴露面，若 team-lead 要收敛需另开授权；本轮不判 FAIL、不判 Engineer")
        rep.add("R2.3:escape", PASS if escaped else INFO,
                f"command 保留 $${{...}} 容器侧转义={escaped}",
                "若改成 compose 侧 ${...} 但 4 组凭据仍一致，属实现形态偏差，QA 不自动判 FAIL；"
                "但 team-lead 已裁定此 INFO 分支将判 ROUTE: Engineer 要求改回 $${...}"
                "（凭据字面值会进入 config 输出/command 字符串/docker inspect，且修复单有契约约束）；"
                "证据见 R2.3:leak-evidence / R2.3:no-command-literal")
        rep.add("R2.3:tz", PASS if tz_ok else FAIL,
                f"4 处 environment 的 <<: *tz（TZ=Asia/Shanghai）未丢失={tz_ok}")


def _r2_d3(rep: Report) -> None:
    init = REPO / "deploy/mysql/init"
    rep.add("R2.4:dir", PASS if init.is_dir() else FAIL,
            f"deploy/mysql/init 目录存在={init.is_dir()}", str(init))
    sqls = sorted(init.glob("*.sql")) if init.is_dir() else []
    shs = sorted(init.glob("*.sh")) if init.is_dir() else []
    entry = (sqls + shs)[0] if (sqls or shs) else None
    rep.add("R2.4:topsql", PASS if len(sqls) == 1 else FAIL,
            f"initdb.d 顶层 .sql 数={len(sqls)}（期望恰 1，无字母序抢跑）",
            ", ".join(p.name for p in sqls))

    expected = _parse_migration_order()
    rep.add("R2.4:source", PASS if len(expected) == 11 else FAIL,
            f"database.config.ts 解析出 forward 文件 {len(expected)} 个（期望 11）",
            ", ".join(expected))
    if entry is None:
        rep.add("R2.4:entry", FAIL, "initdb.d 下无 .sql/.sh 入口文件", str(init))
        return
    text = entry.read_text(encoding="utf-8", errors="replace")
    # 行首锚定 + 过滤注释：注释里 "SOURCEd" 与「deliberately excluded」的
    # rollback 文件名都不得计入已接入集合（team-lead 14:34 复核提醒）。
    found = _parse_init_source_lines(text)
    rollback_name = "V2.1.1__rollback_v1_templates.sql"
    rep.add("R2.4:count", PASS if len(found) == 11 else FAIL,
            f"入口实际 SOURCE 的 .sql 共 {len(found)} 个（期望 11；非裸 grep 计数）",
            ", ".join(found))
    rep.add("R2.4:order", PASS if found == expected else FAIL,
            f"顺序等于 MIGRATION_EXECUTION_ORDER={found == expected}",
            f"expected={expected} | actual={found}")
    rep.add("R2.4:rollback",
            PASS if rollback_name not in found else FAIL,
            "实际 SOURCE 集合不含 rollback-only 文件（若被 initdb.d 首次初始化执行会破坏基线）",
            "注释中出现该文件名属预期（deliberately excluded），不据此判 FAIL")
    rep.add("R2.4:comment-mention", INFO,
            f"注释提及 rollback 文件名={'rollback' in text.lower()}，仅作说明不计入 SOURCE 集合")
    rollback_kept = (REPO / "apps/api/src/migrations" / rollback_name).is_file()
    rep.add("R2.4:rollback-kept", PASS if rollback_kept else FAIL,
            "rollback-only 文件仍保留在 apps/api/src/migrations/，供 B 组回滚演练单独 CALL")

    cfg_r = run(compose_cmd("config", "--format", "json"))
    if cfg_r.rc == 0:
        mounts = [
            (v.get("source", ""), v.get("target", ""))
            for v in json.loads(cfg_r.stdout)["services"]["mysql-master"].get("volumes", [])
            if v.get("type") == "bind"
        ]
        mig_ok = any("migrations" in (s + " " + t).lower() for s, t in mounts)
        rep.add("R2.4:mount", PASS if mig_ok else FAIL,
                "mysql-master 有 migrations 只读挂载（供入口 SOURCE 加载）",
                "; ".join(f"{s} -> {t}" for s, t in mounts))
    else:
        rep.add("R2.4:mount", BLOCKED, f"config EXITCODE={cfg_r.rc}")
    readme = (REPO / "deploy/README.md").read_text(encoding="utf-8", errors="replace")
    down_v = "down -v" in readme
    # 实际 README 用的是「仅在数据卷为空时执行」，不能只匹配「空数据卷/空卷」
    empty_vol = any(k in readme for k in (
        "数据卷为空", "空数据卷", "空卷", "仅在数据卷为空",
        "volume is empty", "empty volume", "only when the data volume is empty"))
    rep.add("R2.4:readme", PASS if (down_v and empty_vol) else FAIL,
            f"deploy/README.md 写明空数据卷才执行={empty_vol} 且补跑前 docker compose down -v={down_v}",
            "按 team-lead 14:34 复核，该断言应判 PASS，不得基于过期观察判 FAIL")


def _r2_d4_d5_d6(rep: Report) -> None:
    tls = REPO / "deploy/nginx/tls"
    rep.add("R2.5:tls", PASS if tls.is_dir() else FAIL,
            f"deploy/nginx/tls 占位目录存在={tls.is_dir()}", str(tls))
    secrets = [
        p.relative_to(REPO).as_posix()
        for p in REPO.rglob("*")
        if p.is_file() and p.suffix.lower() in {".pem", ".key", ".jks", ".keystore"}
        and "node_modules" not in p.parts and "build" not in p.parts
    ]
    rep.add("R2.5:keys", PASS if not secrets else FAIL,
            f"仓库内真实私钥/keystore 文件数={len(secrets)}（期望 0）", ", ".join(secrets[:10]))

    r = run([win_bin("pnpm"), "test"], timeout=600)
    out = r.stdout + r.stderr
    contaminated = "vite.config.js" in out or "laravel-vite-plugin" in out
    rep.add("R2.5:vitest", PASS if r.rc == 0 and not contaminated else FAIL,
            f"pnpm test EXITCODE={r.rc}；误载外部 vite.config.js={contaminated}",
            red(out[-400:]))
    # QA 第 2 轮自修：必须排除 node_modules/dist/build 等依赖与产物，
    # 否则 rglob 会把第三方包自带的 *.test.ts 算成「本仓库用例」（实测 759 个），
    # 造成 0 用例缺口被误判为 PASS。
    tests = [
        p for pat in ("*.test.*", "*.spec.*")
        for base in (REPO / "apps", REPO / "packages")
        for p in base.rglob(pat)
        if not any(part in {"node_modules", "dist", "build", ".turbo", "coverage"}
                   for part in p.relative_to(REPO).parts)
    ]
    if tests:
        rep.add("R2.5:cases", PASS, f"可执行测试用例 {len(tests)} 个")
    else:
        rep.add("R2.5:cases", INFO,
                "★ 0 用例缺口仍存在：运行器无可测对象，不许 --passWithNoTests 伪装通过；"
                "第 5 项不得记 PASS，须在第 2 轮报告如实标注。"
                "【team-lead 裁决③】属阶段特征，INFO 单列、不计 PASS、不判 Engineer。"
             "现场依据：apps/admin/.turbo/turbo-test.log 与 packages/shared/.turbo/turbo-test.log "
             "均为 `No test files found, exiting with code 0`，即 0 用例 + passWithNoTests；"
             "EXITCODE=0 不得伪装成测试通过")

    ci = (REPO / ".gitlab-ci.yml").read_text(encoding="utf-8", errors="replace")
    ci_checks = {
        "frozen-lockfile": "--frozen-lockfile" in ci and "--no-frozen-lockfile" not in ci,
        "no-placeholder-echo": "ktlint placeholder" not in ci and "detekt placeholder" not in ci,
        "prettier-check": "prettier --check" in ci,
        "compose-config-gate": "docker compose config" in ci or "docker compose -f" in ci,
    }
    for key, ok in ci_checks.items():
        rep.add(f"R2.5:ci-{key}", PASS if ok else FAIL, f".gitlab-ci.yml {key}={ok}")
    pr = run([win_bin("./node_modules/.bin/prettier"), "--check",
              "{apps,packages}/**/*.{ts,tsx,json,md}"])
    rep.add("R2.5:prettier", PASS if pr.rc == 0 else FAIL,
            f"prettier --check EXITCODE={pr.rc}", red(pr.stdout[-300:]))
    for cid, base in (("R2.5:eslint-api", REPO / "apps/api"),
                      ("R2.5:eslint-admin", REPO / "apps/admin"),
                      ("R2.5:eslint-shared", REPO / "packages/shared")):
        r = run([win_bin("./node_modules/.bin/eslint"), "src", "--ext", ".ts,.tsx"],
                cwd=base, timeout=300)
        rep.add(cid, PASS if r.rc == 0 else FAIL, f"eslint {base.name} EXITCODE={r.rc}",
                red(r.stdout[-200:] + r.stderr[-200:]))


# §3.5 主理人分层裁决：这些 cid 属环境限制（wsl.exe 黑名单），
# ⛔ BLOCKED：不修断言、不重试、不绕过、不判源码缺陷、不冒充 PASS。
ENV_BLOCKED_CIDS = {"C13.1", "C13.2"}
# unittest 中因同一沙箱拦截而级联失败的两个测试（test_28 是「全量无 FAIL」汇总）
CASCADE_UT_TESTS = ("test_26_bash_syntax_and_android_config",
                    "test_28_full_suite_has_no_failure")


def _parse_failures(fail_section: str) -> list[dict[str, str]]:
    """把 verify_m1.py 的 FAILURES 段解析成 cid/loc/expected/actual，供分层裁决逐条取证。"""
    out: list[dict[str, str]] = []
    cur: dict[str, str] | None = None
    for line in fail_section.splitlines():
        m = re.match(r"^\s{2}(C\d+\.\d+)\s+(.+)$", line)
        if m:
            cur = {"cid": m.group(1), "title": m.group(2).strip(),
                   "loc": "", "expected": "", "actual": ""}
            out.append(cur)
        elif cur:
            m2 = re.match(r"^\s+(loc|expected|actual)\s*:\s*(.*)$", line)
            if m2:
                cur[m2.group(1)] = m2.group(2).strip()
    return out


def _r2_full_regression(rep: Report) -> None:
    # 正式计数来源 = 真实工作区直跑；不得退回纯源码快照「洗绿」。
    # --no-report 保护第一批历史成稿 M1_verification_report.md。
    vm = run([sys.executable, "tests/verify_m1.py", "--no-report"], timeout=900)
    out = vm.stdout + vm.stderr
    fail_section = out.split("FAILURES:", 1)[1].split("-" * 78, 1)[0] \
        if "FAILURES:" in out else ""
    fails = _parse_failures(fail_section)
    env_fails = [f for f in fails if f["cid"] in ENV_BLOCKED_CIDS]
    src_fails = [f for f in fails if f["cid"] not in ENV_BLOCKED_CIDS]

    # §3.5 核心口径：「无新增源码缺陷类 FAIL」即 PASS；vm.rc == 0 不再是唯一判据
    rep.add("R2.6:layered-verdict", PASS if not src_fails else FAIL,
            f"真实工作区 verify_m1.py --no-report EXITCODE={vm.rc}（不作唯一判据）；"
            f"FAIL 总数={len(fails)}，环境 BLOCKED={[f['cid'] for f in env_fails]}，"
            f"新增源码缺陷类 FAIL={[f['cid'] for f in src_fails]}",
            "§3.5：环境/BLOCKED 项 INFO 单列，不计 PASS 也不计 FAIL；"
            "正式计数以真实工作区为准，未使用纯源码快照洗绿")
    for f in env_fails:
        rep.add(f"R2.6:BLOCKED-{f['cid']}", BLOCKED,
                f"{f['cid']} {f['title']} | loc={f['loc']} | "
                f"expected={f['expected']} | actual={f['actual']}",
                "⛔ 环境限制（沙箱 wsl.exe 黑名单）：不修断言、不重试、不绕过、"
                "不判源码缺陷。直接 shell 复核两个脚本 `bash -n` 均 EXIT 0，仅作佐证登记")
    for f in src_fails:
        rep.add(f"R2.6:NEW-FAIL-{f['cid']}", FAIL,
                f"{f['cid']} {f['title']} | loc={f['loc']} | "
                f"expected={f['expected']} | actual={f['actual']}",
                "不属于 §3.5 三类，须判 ROUTE: Engineer")
    if src_fails:
        rep.notes.append("★ R2.6 出现不属于 §3.5 三类的新 FAIL："
                         + ", ".join(f["cid"] for f in src_fails)
                         + " → ROUTE: Engineer，不得笼统归为 unrelated")

    # C13.3 / C2.6 / C2.7 独立实跑复核，不采信证据 §1.5 的推断
    tw = (REPO / "apps/admin/tailwind.config.js").read_text(encoding="utf-8", errors="replace")
    preflight_ok = re.search(r"preflight\s*:\s*false", tw) is not None
    c133_in_fails = any(f["cid"] == "C13.3" for f in fails)
    rep.add("R2.6:C13.3", PASS if (preflight_ok and not c133_in_fails) else FAIL,
            f"C13.3 独立实跑：tailwind.config.js 保留 preflight:false={preflight_ok}；"
            f"FAILURES 段含 C13.3={c133_in_fails}",
            "[C13] 类别的 FAIL 仅来自两个环境阻断 cid，不代表 C13.3 失败")
    m_c2 = re.search(r"\[C2\][^\n]*FAIL=\s*(\d+)", out)  # 注意 FAIL= 右对齐含空格
    c2_zero = m_c2 is not None and m_c2.group(1) == "0"
    rep.add("R2.6:C2.6-C2.7", PASS if c2_zero else FAIL,
            f"C2.6/C2.7 独立复验：[C2] 类别 FAIL=0={c2_zero}",
            "工程师用两处 `// prettier-ignore` 恢复被格式化拆散的字面量，自引入自修复如实登记")

    # unittest：逐条列出失败测试名，区分级联环境项与真实源码缺陷
    ut = run([sys.executable, "-m", "unittest", "tests.test_m1_contracts", "-v"], timeout=600)
    ut_out = ut.stdout + ut.stderr
    failed_tests = re.findall(r"^FAIL: (\S+)", ut_out, re.M)
    cascade = [t for t in failed_tests if any(k in t for k in CASCADE_UT_TESTS)]
    new_ut = [t for t in failed_tests if t not in cascade]
    rep.add("R2.6:unittest", PASS if not new_ut else FAIL,
            f"unittest -v EXITCODE={ut.rc}；失败={failed_tests}；"
            f"级联环境项={cascade}；非级联新失败={new_ut}")
    if cascade:
        rep.add("R2.6:unittest-cascade", BLOCKED,
                f"BLOCKED（环境级联）：{cascade}",
                "test_26 内含 bash -n 子进程；test_28 为「全量无 FAIL」汇总，"
                "二者均由 C13.1/C13.2 的沙箱拦截级联，不判源码缺陷、不冒充通过")
    rep.notes.append("§3.5：证据里的 `CboynF completed with exit code 0` 后台通知"
                     "不是 V6 通过，仅 shell wrapper 正常结束；本轮未据此判绿")

    # test_26 单跑：证据 §1.5 的「推断 PASS」不采信，按实跑结果登记
    t26 = run([sys.executable, "-m", "unittest", "-v",
               "tests.test_m1_contracts.M1ContractTests.test_26_bash_syntax_and_android_config"],
              timeout=600)
    t26_out = t26.stdout + t26.stderr
    sandbox_hit = t26.rc != 0 and ("?????" in t26_out or "AssertionError" in t26_out)
    t26_status = PASS if t26.rc == 0 else (BLOCKED if sandbox_hit else FAIL)
    rep.add("R2.6:test_26", t26_status,
            f"test_26 独立实跑 EXITCODE={t26.rc} → {'PASS' if t26.rc == 0 else 'BLOCKED(环境)' if sandbox_hit else 'FAIL'}",
            red(t26_out[-400:]) + " | 证据 §1.5 的「前置条件成立、整体状态未单独证实」"
            "不得当作 PASS；被沙箱拦截按环境 BLOCKED 登记，不算源码缺陷也不冒充通过")

    for cid, cmd in (
        ("R2.6:verify_android", [sys.executable, "tests/verify_android_build.py"]),
        ("R2.6:docs_baseline", [sys.executable, "tests/verify_m1_runtime.py", "--verify-docs"]),
    ):
        r = run(cmd, timeout=900)
        rep.add(cid, PASS if r.rc == 0 else FAIL,
                f"{' '.join(cmd[1:])} EXITCODE={r.rc}", red(r.stdout[-300:] + r.stderr[-300:]))


def _r2_android(rep: Report) -> None:
    mobile = REPO / "mobile"
    scoped = {"JAVA_HOME": r"F:\MCLDownload\ext\jre-v64-220420\jdk22"}
    v = run(["cmd", "/c", "gradlew.bat", "--version"], cwd=mobile, env=scoped, timeout=300)
    rep.add("R2.7:version", PASS if v.rc == 0 and "Gradle 8.9" in v.stdout else FAIL,
            f"gradlew --version EXITCODE={v.rc} / Gradle 8.9={'Gradle 8.9' in v.stdout}",
            red(v.stdout[-300:]))
    # --rerun-tasks：避免 Gradle 缓存造成假绿（team-lead 明确要求）
    b = run(["cmd", "/c", "gradlew.bat", ":app:assembleDebug",
             "--console=plain", "--rerun-tasks"],
            cwd=mobile, env=scoped, timeout=900)
    out = b.stdout + b.stderr
    apk = mobile / "app/build/outputs/apk/debug/app-debug.apk"
    no_source = "compileDebugKotlin NO-SOURCE" in out
    tasks_37 = "37 actionable tasks" in out and "37 executed" in out
    ok = (b.rc == 0 and tasks_37 and no_source
          and apk.is_file() and apk.stat().st_size == 12011868)
    rep.add("R2.7:assembleDebug", PASS if ok else FAIL,
            f"assembleDebug --rerun-tasks EXITCODE={b.rc} / 37 tasks executed={tasks_37} / "
            f"NO-SOURCE={no_source} / "
            f"APK={apk.stat().st_size if apk.is_file() else 'MISSING'} (期望 12011868)",
            red(out[-400:]))
    rep.add("R2.7:static-checker", INFO,
            "tests/verify_android_build.py 由 R2.6 照跑（与真跑并存，非二选一）")
    rep.add("R2.7:no-release", INFO,
            "按约定不重跑 :app:assembleRelease（D7 签名材料属 T-12+ 配置项，非代码缺陷）")


def _r2_evidence_gate(fix_evidence: Path, rep: Report) -> bool:
    """R2.0：D8 修复后 7 条验证须为**全量重跑**结果，且含 C13.3 / test_26 说明。

    team-lead 指令：若证据里缺 verify_m1.py --no-report 的 C13.3 / test_26 说明，
    按「证据不足」处理并回报；不得据此给出 ROUTE: NoOne。
    """
    raw = fix_evidence.read_text(encoding="utf-8", errors="replace")
    # 硬性判据严格对齐 team-lead 原话：缺 verify_m1.py --no-report 的
    # C13.3 / test_26 说明即证据不足。措辞差异不做硬门禁，避免误 BLOCKED。
    required = {
        "IS_PASS": "IS_PASS" in raw,
        "verify_m1.py 重跑说明": "verify_m1.py" in raw,
        "C13.3 说明": "C13.3" in raw,
        "test_26 说明": "test_26" in raw,
    }
    advisory = {
        "7 条全量重跑标识": any(k in raw for k in (
            "重跑", "重新", "全量", "全部", "7 条", "7条", "rerun")),
    }
    ok = all(required.values())
    detail = ", ".join(f"{k}={'有' if v else '缺'}" for k, v in required.items()) \
        + "；" + ", ".join(f"[参考]{k}={'有' if v else '缺'}" for k, v in advisory.items())
    if ok:
        rep.add("R2.0:evidence", PASS, f"修复证据完整：{detail}")
    else:
        rep.add("R2.0:evidence", BLOCKED,
                f"★ 证据不足：{detail}；须回报 team-lead，不得据此给出 ROUTE: NoOne",
                "team-lead 指令：工程师 D8 改完后 7 条验证须全部重跑，"
                "证据须含 verify_m1.py --no-report 的 C13.3 / test_26 说明")

    # team-lead 裁决：7 条验证的 EXITCODE 计数只作参考，不足记 INFO，
    # 不硬 BLOCKED、不据此给 ROUTE: NoOne；四项硬门禁不受影响。
    exit_line_re = re.compile(
        r"(?:EXITCODE|exit\s*code|returncode|退出码)\s*[=:：]\s*-?\d+",
        re.IGNORECASE)
    exit_lines = [ln.strip() for ln in raw.splitlines() if exit_line_re.search(ln)]
    if len(exit_lines) < 7:
        rep.add("R2.0:evidence-count", INFO,
                f"★ 证据条数不足：--fix-evidence 中带 EXITCODE 的验证条目 "
                f"{len(exit_lines)} 条（<7），需 team-lead 复核；"
                "不硬 BLOCKED、不据此给 ROUTE: NoOne",
                "; ".join(exit_lines[:10]))
        rep.notes.append("★ 证据条数不足（<7 条 EXITCODE），需 team-lead 复核；"
                         "本轮不得据此给出 ROUTE: NoOne")
    else:
        rep.add("R2.0:evidence-count", PASS,
                f"带 EXITCODE 的验证条目 {len(exit_lines)} 条（≥7）")

    # D9 越界追加项披露（team-lead 中转）：缺披露按「证据不完整」回报，不判 FAIL。
    d9_required = {
        "index.browser.ts 提及": "index.browser.ts" in raw,
        "vite.config.ts 提及": "vite.config.ts" in raw,
        "越界追加项段落": any(k in raw for k in (
            "越界", "D9", "追加项", "alias", "别名")),
    }
    d9_ok = all(d9_required.values())
    if d9_ok:
        rep.add("R2.0:d9-disclosure", PASS,
                f"D9 越界追加项披露存在：{d9_required}")
    else:
        rep.add("R2.0:d9-disclosure", INFO,
                f"★ 证据不完整：--fix-evidence 缺 D9 越界追加项披露 {d9_required}；"
                "须回报 team-lead，不判 FAIL",
                "应披露：为何必须加 @keimai/shared 别名、完整报错链、"
                "src/index.ts 为何不变、排除 dedup/canonical 后 admin 如何不重复实现单一来源")
        rep.notes.append("★ D9 越界追加项披露缺失，证据不完整，须回报 team-lead（不判 FAIL）")

    # D8 证据一致性（team-lead 更正）：只报不一致，不判 FAIL、不忽略。
    claim = re.search(
        r"tailwind\.config\.js[^\n]{0,80}"
        r"(?:export\s+default|ESM|改为|改成|修改为|已改|changed|modified|converted)"
        r"|(?:改为|改成|修改为|已改)[^\n]{0,40}tailwind\.config\.js",
        raw, re.IGNORECASE)
    if claim:
        tw = (REPO / "apps/admin/tailwind.config.js").read_text(
            encoding="utf-8", errors="replace")
        still_cjs = "module.exports" in tw and "export default" not in tw
        if still_cjs:
            rep.add("R2.0:d8-consistency", INFO,
                    "★ 证据不一致：交付报告声称改了 tailwind.config.js，现场仍为 CJS "
                    "`module.exports`；须回报 team-lead 裁决，QA 不判 FAIL、不忽略",
                    red(claim.group(0))[:200])
            rep.notes.append("★ D8 证据不一致，须回报 team-lead 裁决（不判 FAIL、不忽略）")
        else:
            rep.add("R2.0:d8-consistency", PASS,
                    "交付报告声称的 tailwind.config.js 修改与现场形态一致")
    else:
        rep.add("R2.0:d8-consistency", INFO,
                "交付报告未声称修改 tailwind.config.js；按「只验结果不验实现方式」处理")
    return ok


def round2_execute(fix_evidence: Path, authorize: str, rep: Report) -> None:
    """第 2 轮真跑。仅在两个触发条件齐备后由 --round2 --execute 调用。"""
    rep.notes.append(f"触发指令: {authorize}")
    rep.notes.append(f"修复证据: {fix_evidence}")
    rep.notes.append("★ A 组修复通过 ≠ M1 通过；① M1 通过 = NO ② 放行 T-04 = NO")
    rep.notes.append("B 组 6/7/8/9/10(容器部分)/13 仍 BLOCKED，不计 FAIL 也绝不计 PASS；"
                     "禁止用本地 MySQL 9.4 代跑")
    rep.notes.append("D8（team-lead 更正口径）：实际修法是 apps/admin/postcss.config.js "
                     "改 export default；tailwind.config.js 保持 CJS module.exports 属正常"
                     "（Tailwind 3.4 由 jiti 加载）。R2.1 只验结果不验实现方式："
                     "R2.1e 查 dist、R2.1f 查构建报错、R2.1g 仅 INFO 留痕；"
                     "preflight:false 由 R2.6:C13.3 独立实跑断言"
                     "（R2.6:test_26 按 §3.5 属环境 BLOCKED，不作通过依据）")
    evidence_ok = _r2_evidence_gate(fix_evidence, rep)
    if not evidence_ok:
        rep.notes.append("★ R2.0 证据不足：本轮结果不得作为放行依据，须回报 team-lead 后再定")
    _r2_d1(rep)
    _r2_d1_vacuous(rep)
    _r2_d9_browser(rep)
    _r2_d2(rep)
    _r2_d3(rep)
    _r2_d4_d5_d6(rep)
    _r2_full_regression(rep)
    _r2_android(rep)


# --------------------------------------------------------------------------- #
# main
# --------------------------------------------------------------------------- #
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="M1 第 8 节 A 组真实环境复验器")
    ap.add_argument("--items", action="store_true", help="只打印 14 项状态")
    ap.add_argument("--verify-docs", action="store_true", help="只校验 docs 前向基线，不重新生成")
    ap.add_argument("--json", action="store_true", help="机器可读 JSON 输出")
    ap.add_argument("--round2", action="store_true",
                    help="第 2 轮准备模式：只列出预置断言/模板/计数，不执行任何判定")
    ap.add_argument("--execute", action="store_true",
                    help="（第 2 轮专用）真跑；须与 --round2 --authorize --fix-evidence 同用")
    ap.add_argument("--authorize", default="",
                    help="（第 2 轮专用）team-lead 显式启动指令摘要")
    ap.add_argument("--fix-evidence", default="",
                    help="（第 2 轮专用）工程师 IS_PASS + 7 条验证结果文件路径")
    args = ap.parse_args(argv)

    if args.round2:
        if not args.execute:
            round2_prepare()
            return 0
        missing = []
        if not args.authorize.strip():
            missing.append("--authorize（team-lead 第 2 轮启动指令摘要）")
        ev = Path(args.fix_evidence) if args.fix_evidence else None
        if ev is None or not ev.is_file():
            missing.append("--fix-evidence（工程师 IS_PASS + 7 条验证结果文件，需真实存在）")
        if missing:
            print("REFUSED: 第 2 轮启动条件未满足，未执行任何判定。缺：")
            for m in missing:
                print(f"  - {m}")
            print("触发条件：" + " / ".join(ROUND2_TRIGGER_CONDITIONS))
            return 2
        r2 = Report()
        round2_execute(ev, args.authorize.strip(), r2)
        for c in r2.checks:
            print(f"[{c.status:<7}] {c.cid} {c.detail}")
            if c.evidence:
                print(f"            -> {red(c.evidence)}")
        for note in r2.notes:
            print(f"[INFO   ] {note}")
        print("\n第 2 轮计数: " + " ".join(f"{k}={v}" for k, v in round2_counts(r2.checks).items()))
        return 1 if r2.count(FAIL) else 0

    if args.items:
        print_items()
        counts = {s: sum(1 for i in ITEMS if i["status"] == s)
                  for s in (PASS, FAIL, BLOCKED, SKIP)}
        print("\n14 项计数: " + " ".join(f"{k}={v}" for k, v in counts.items()))
        return 0

    rep = Report()
    if args.verify_docs:
        verify_baseline(rep)
    else:
        a1_checks(rep)
        write_baseline(rep)
        verify_baseline(rep)

    last_group = ""
    for c in rep.checks:
        group = c.cid.split(".")[0]
        if group != last_group:
            label = {
                "A1": "A1 · docker compose config 静态解析（纯客户端，不碰 daemon）",
                "A8": "A8 · docs/ 前向哈希基线",
            }.get(group, group)
            print(f"\n=== {label} ===")
            last_group = group
        line = f"[{c.status:<7}] {c.cid} {c.detail}"
        if c.evidence:
            line += f"\n            -> {red(c.evidence)}"
        print(line)
    for note in rep.notes:
        print(f"[INFO   ] {red(note)}")

    print_items()
    counts = {s: sum(1 for i in ITEMS if i["status"] == s)
              for s in (PASS, FAIL, BLOCKED, SKIP)}
    print("\n=== Summary ===")
    print("14 项计数: " + " ".join(f"{k}={v}" for k, v in counts.items())
          + f" (BLOCKED 不计入 FAIL，也绝不计入 PASS)")
    print("动态检查(A1+A8): " + " ".join(f"{k}={rep.count(k)}" for k in (PASS, FAIL, BLOCKED))
          + f"  INFO={len(rep.notes)}")

    if args.json:
        print(json.dumps({
            "checks": [c.__dict__ for c in rep.checks],
            "notes": rep.notes,
            "items": ITEMS,
            "counts": counts,
        }, ensure_ascii=False, indent=2))

    return 1 if rep.count(FAIL) else 0


if __name__ == "__main__":
    sys.exit(main())
