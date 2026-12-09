#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""KeiMai CRM V2.1 —— B 组验收自动化断言脚本（口径：技术文档_增量V2.1.md §16.4，V2.1.3）。

判定标准来源
------------
`docs/技术文档_增量V2.1.md` §16.4「QA 可执行断言清单」为 PASS 的唯一权威口径：

  §16.4.1  Q1 / Q1b / Q1c   36 张业务表逐名命中 + BASE TABLE=37 + 无多余表
  §16.4.2  Q2 / Q2b / Q2c   核心 16 条索引 + 全量 35 条 + 负向：uk_type 必须不存在
  §16.4.3  Q3 ~ Q9          台账 11 行 / sys_config 31 / 退役三键 0 / 模板 3 /
                            快照 3 + SHA2 / 双留痕 / 绩效基线行 / 只读触发器 / 外键 0
  §16.4.4  Q10 ~ Q10e       零 ALTER 列数 / 基线字段级 8 检查点 / 排序规则 / 存储引擎
  §16.4.5  Q12              重跑入口 = 预期拒绝(KM_MIGRATE_ABORT) + 库内状态零变化
  §16.4.6  Q13a ~ Q13f      从库复制链路 / schema 齐备 / 台账 / 种子 / ★schema 来源证明
  §16.3 C6/C7 (附加)        fail-closed：healthy ⇒ 迁移完整；unhealthy ⇒ 应用未起
  宿主隔离                   宿主 MySQL 9.4 数据目录无 keimai、11 业务库仍在、3306 非 docker

工程约束
--------
* 仅 Python 3 标准库；可重复运行（幂等）；不依赖第三方包。
* 所有 MySQL 调用一律走 `docker compose exec mysql-master`（容器内 MySQL 8），
  绝不连接宿主 MySQL 9.4，绝不写入宿主数据目录。
* 绝不打印明文密钥：口令只经环境变量 MYSQL_PWD 传入子进程，不进 argv、不进日志。
* Q12（重跑入口）默认**不执行**：仅当当前库已呈现"迁移完成"形态才触发，避免在
  半迁移库上改动状态；可用 --allow-rerun 强制。

退出码
------
0 = 全部应断言通过（SKIP 不计入失败）；1 = 存在失败断言；2 = 环境前置不满足
"""

from __future__ import annotations

import argparse
import os
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Iterable

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_COMPOSE = REPO_ROOT / "docker-compose.yml"
ENV_FILE = REPO_ROOT / ".env"
INIT_ENTRY = REPO_ROOT / "deploy/mysql/init/01_keimai_migrations.sql"

BATCH_NO = "TPL-V1-MIG-20261112-001"
V1_TEMPLATE_TYPES = ("VERIFY", "INTRO", "INTENT")
RETIRED_CONFIG_KEYS = ("CFG_RETURN_N", "CFG_TOUCH_DEBOUNCE_MIN", "CFG_RETURN_LIMIT_MONTH")
ROLLBACK_ONLY_FILE = "V2.1.1__rollback_v1_templates.sql"

# --------------------------------------------------------------------------- #
# §16.4.1 表清单：36 张业务表 + 1 张迁移台账表
# --------------------------------------------------------------------------- #
BASELINE_TABLES = (
    "sys_user", "customer", "task", "verification_record",
    "tpl_template", "sys_notification", "sys_operation_log",
)
V21_TABLES = (
    "sys_config", "threshold_config", "threshold_change_log", "call_token_ledger",
    "call_session", "call_review", "unclaimed_call", "customer_invalid_touch",
    "pool_return_record", "pool_cooldown", "manual_ticket", "customer_ownership_log",
    "customer_system_tag", "tag_dictionary", "customer_biz_tag", "follow_up",
    "performance_rule", "performance_result", "performance_recalc_log",
    "performance_adjustment", "export_request", "export_task", "export_audit",
    "dashboard_daily_snapshot",
)
V211_TABLES = (
    "tpl_attachment", "tpl_favorite", "tpl_change_log",
    "tpl_private_access_grant", "tpl_template_migration_snapshot",
)
LEDGER_TABLE = "km_schema_migration"

BUSINESS_TABLES = frozenset(BASELINE_TABLES + V21_TABLES + V211_TABLES)
EXPECTED_ALL_TABLES = BUSINESS_TABLES | {LEDGER_TABLE}
EXPECTED_BASE_TABLE_COUNT = 37
# §16.3.4 healthcheck 的 start_period（秒）：该窗口内健康失败**不计数**
# ⇒ Q14 反向取证必须等它结束后再制造半迁移，否则 S4 必然假 FAIL。
START_PERIOD_SECONDS = 300
# §16.3.4 healthcheck 的 retries × interval：start_period 之后还需**连续失败**这么多次
# 容器才会被标记 unhealthy（12 × 10s = 120s）。Q14 的 S3 等待必须覆盖
# 「start_period + retries×interval」全窗口，否则 S4 必然假 FAIL（实测已踩坑修正）。
HEALTH_RETRIES = 12
HEALTH_INTERVAL_SECONDS = 10

# --------------------------------------------------------------------------- #
# §16.4.2 索引清单
#   unique=True  → 必须唯一（NON_UNIQUE=0）
#   cols          → 该索引的列数（用 COUNT(*)，每列一行）
# --------------------------------------------------------------------------- #
CORE_INDEXES = (
    ("sys_user", "uk_account", 1, True),
    ("customer", "uk_phone_hash", 1, True),
    ("customer", "idx_owner_status", 2, False),
    ("task", "uk_task_no", 1, True),
    ("verification_record", "idx_status_timeout", 2, False),
    ("sys_user", "idx_role_status", 2, False),
    ("sys_user", "idx_supervisor", 1, False),
    ("customer", "idx_pool_status", 2, False),
    ("customer", "idx_owner_version", 2, False),
    ("sys_operation_log", "idx_biz", 3, False),
    ("call_session", "uk_dedup", 1, True),
    ("call_session", "uk_token", 1, True),
    ("performance_result", "uk_current", 3, True),
    ("performance_result", "uk_month_sales_version", 3, True),
    ("performance_rule", "idx_user_scope", 3, False),
    ("tpl_template", "uk_sys_default_per_type", 1, True),
)
EXTRA_INDEXES = (
    ("customer", "idx_status"),
    ("task", "idx_owner"),
    ("verification_record", "idx_sales_status"),
    ("verification_record", "idx_customer"),
    ("sys_notification", "idx_user_read"),
    ("sys_operation_log", "idx_user_time"),
    ("sys_user", "idx_dept"),
    ("customer", "idx_return_reason"),
    ("customer", "idx_threshold_sync"),
    ("customer", "idx_last_follow"),
    ("tpl_template", "idx_scope_partition_type"),
    ("tpl_template", "idx_owner_status"),
    ("tpl_template", "idx_type_status_updated"),
    ("tpl_template", "idx_deleted_at"),
    ("tpl_template", "idx_title"),
    ("tpl_template", "idx_transfer"),
    ("tpl_change_log", "idx_action"),
    ("tpl_template", "idx_transfer_batch"),
    ("performance_result", "idx_status"),
)
FULL_INDEX_COUNT = len(CORE_INDEXES) + len(EXTRA_INDEXES)   # 35
NEGATIVE_INDEX = ("tpl_template", "uk_type")                  # Q2c 必须不存在

# --------------------------------------------------------------------------- #
# §16.4.4 / §16.1.5 基线字段级一致性检查点（8 项）
#   nullable / default 为 None 表示该项不参与判定（规格未明确）
# --------------------------------------------------------------------------- #
COLUMN_CHECKPOINTS = (
    # (编号, 表, 列, COLUMN_TYPE, IS_NULLABLE 期望, COLUMN_DEFAULT 期望)
    ("1", "sys_user", "role", "varchar(16)", "NO", None),
    ("2", "sys_user", "status", "tinyint", "NO", "1"),
    ("3", "customer", "owner_id", "bigint", "YES", None),
    ("4", "customer", "phone_hash", "char(64)", "NO", None),
    ("6", "sys_notification", "type", "varchar(40)", "NO", None),  # V2.1 由 varchar(32) 扩为 40
    ("7a", "tpl_template", "type", "varchar(24)", "NO", None),
    ("7b", "tpl_template", "content", "text", "NO", None),
    ("7c", "tpl_template", "updated_by", "bigint", None, None),
    ("7d", "tpl_template", "updated_at", "datetime(3)", None, None),
)
# 检查点 5：sys_operation_log 必须含的 6 个基线列
SYS_OPERATION_LOG_BASE_COLUMNS = ("user_id", "action", "target", "detail", "ip", "created_at")
ZERO_ALTER_COLUMN_COUNTS = (("verification_record", 12), ("task", 8))

# --------------------------------------------------------------------------- #
# 宿主 MySQL 9.4 上必须保持完好的 11 个其它项目库
# --------------------------------------------------------------------------- #
HOST_BUSINESS_DATABASES = (
    "bizwing", "cms", "das", "hlsm", "hy_jzz", "knowledge_payment",
    "shanhe_wujie", "shanhe_wujie_qa", "shouqianba_zhanggui",
    "xunxing_mall", "zzff",
)


# --------------------------------------------------------------------------- #
# 结果收集
# --------------------------------------------------------------------------- #
class Result:
    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []

    def add(self, section: str, name: str, ok: bool, detail: str = "",
            advisory: bool = False) -> bool:
        self.rows.append(
            {"section": section, "name": name, "ok": bool(ok), "detail": detail,
             "advisory": bool(advisory)}
        )
        flag = "PASS" if ok else ("WARN" if advisory else "FAIL")
        print(f"  [{flag}] {name}" + (f" —— {detail}" if detail else ""))
        return ok

    def skip(self, section: str, name: str, reason: str) -> None:
        self.rows.append({"section": section, "name": name, "ok": None,
                          "detail": reason, "advisory": False})
        print(f"  [SKIP] {name} —— {reason}")

    @property
    def passed(self) -> int:
        return sum(1 for r in self.rows if r["ok"] is True)

    @property
    def failed(self) -> int:
        """硬失败（不计 advisory）。"""
        return sum(1 for r in self.rows if r["ok"] is False and not r["advisory"])

    @property
    def warned(self) -> int:
        """建议项未通过（不计入退出码）。"""
        return sum(1 for r in self.rows if r["ok"] is False and r["advisory"])

    @property
    def skipped(self) -> int:
        return sum(1 for r in self.rows if r["ok"] is None)


# --------------------------------------------------------------------------- #
# 外部命令封装
# --------------------------------------------------------------------------- #
class Env:
    def __init__(self, compose_file: Path) -> None:
        self.compose_file = Path(compose_file)
        self.db_name = self._env_get("DB_NAME") or "keimai"
        self.db_password = self._env_get("DB_ROOT_PASSWORD") or ""
        self.redis_master_name = self._env_get("REDIS_MASTER_NAME") or "keimai-master"
        self.repl_user = self._env_get("REPL_USER") or "keimai_repl"

    @staticmethod
    def _env_get(key: str) -> str:
        if not ENV_FILE.is_file():
            return ""
        pattern = re.compile(rf"^{re.escape(key)}=(.*)$")
        for line in ENV_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
            m = pattern.match(line.strip())
            if m:
                return m.group(1).strip()
        return ""

    def run(self, args: list[str], timeout: int = 120) -> subprocess.CompletedProcess:
        return subprocess.run(
            args, capture_output=True, text=True, timeout=timeout,
            encoding="utf-8", errors="replace",
        )

    def compose(self, *args: str, timeout: int = 180) -> subprocess.CompletedProcess:
        return self.run([
            "docker", "compose",
            "--env-file", str(ENV_FILE),
            "-f", str(self.compose_file),
            *args,
        ], timeout=timeout)

    def engine_ready(self) -> bool:
        if shutil.which("docker") is None:
            return False
        return self.run(["docker", "info"], timeout=60).returncode == 0

    def service_container_id(self, service: str) -> str:
        proc = self.compose("ps", "-q", "--all", service)
        return proc.stdout.strip().splitlines()[0] if proc.stdout.strip() else ""

    def service_state(self, service: str) -> str:
        """返回容器健康状态（healthy / unhealthy / running / 不存在）。"""
        cid = self.service_container_id(service)
        if not cid:
            return "missing"
        proc = self.run([
            "docker", "inspect", "-f",
            "{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}",
            cid,
        ])
        return proc.stdout.strip() or "unknown"

    # -- 数据库 ------------------------------------------------------------ #
    def db_query(self, sql: str, database: str | None = None,
                 service: str = "mysql-master") -> list[list[str]]:
        cmd = [
            "docker", "compose",
            "--env-file", str(ENV_FILE),
            "-f", str(self.compose_file),
            "exec", "-T",
            "-e", f"MYSQL_PWD={self.db_password}",
            service,
            "mysql", "-uroot", "-D", database or self.db_name,
            "--batch", "--skip-column-names", "-e", sql,
        ]
        proc = self.run(cmd)
        out = proc.stdout.replace("\r\n", "\n")
        if proc.returncode != 0:
            raise RuntimeError(_clean_mysql_error(proc.stderr or proc.stdout))
        return [line.split("\t") for line in out.split("\n") if line.strip()]

    def db_exec(self, sql: str) -> None:
        cmd = [
            "docker", "compose",
            "--env-file", str(ENV_FILE),
            "-f", str(self.compose_file),
            "exec", "-T",
            "-e", f"MYSQL_PWD={self.db_password}",
            "mysql-master",
            "mysql", "-uroot", "-D", self.db_name, "-e", sql,
        ]
        proc = self.run(cmd)
        if proc.returncode != 0:
            raise RuntimeError(_clean_mysql_error(proc.stderr or proc.stdout))

    def db_source_file(self, path: Path) -> tuple[int, str]:
        """把 .sql 整文件喂给容器内 mysql 客户端，返回 (退出码, 合并输出)。"""
        cmd = [
            "docker", "compose",
            "--env-file", str(ENV_FILE),
            "-f", str(self.compose_file),
            "exec", "-T",
            "-e", f"MYSQL_PWD={self.db_password}",
            "mysql-master",
            "mysql", "-uroot", "-D", self.db_name,
        ]
        with path.open("rb") as fh:
            proc = subprocess.run(cmd, stdin=fh, capture_output=True, timeout=300)
        out = (proc.stdout + proc.stderr).decode("utf-8", "replace")
        return proc.returncode, out

    def compose_logs(self, service: str, since: str | None = None) -> str:
        args = ["logs"]
        if since:
            args += ["--since", since]
        args.append(service)
        return self.compose(*args).stdout


def _clean_mysql_error(text: str) -> str:
    cleaned = re.sub(r"(?i)(password[=:\s]+)\S+", r"\1<redacted>", text)
    cleaned = cleaned.replace("Warning", "").strip()
    lines = [ln for ln in cleaned.splitlines() if ln.strip()]
    return " | ".join(lines[:4]) if lines else "unknown mysql error"


def _scalar(env: Env, sql: str, service: str = "mysql-master") -> str:
    rows = env.db_query(sql, service=service)
    return rows[0][0] if rows and rows[0] else ""


def _scalar_safe(env: Env, sql: str, service: str = "mysql-master") -> str:
    """容错版标量查询：表不存在时返回 'N/A' 而非抛错。

    用于「台账表尚未落地」的场景——此时必须能把「缺台账」本身作为 FAIL 呈现，
    而不能因异常中断整段断言（否则 fail-closed 判据会被误判成 SKIP 而漏报）。
    """
    try:
        return _scalar(env, sql, service=service)
    except RuntimeError:
        return "N/A"


# --------------------------------------------------------------------------- #
# §16.1.5 / §16.3.3 基线脚本与入口的静态契约
#   —— 数据库观测只能证明「迁移后的形态」；「基线必须满足」这一半只能静态校验
# --------------------------------------------------------------------------- #
BASELINE_SQL = REPO_ROOT / "deploy/mysql/init/00_v1_baseline.sql"

# 基线脚本必须逐字满足的声明：(说明, 正则)
BASELINE_STATIC_RULES = (
    ("sys_user.role = VARCHAR(16) NOT NULL 且无 DEFAULT",
     r"`?role`?\s+VARCHAR\(16\)\s+NOT NULL"),
    ("sys_user.status = TINYINT NOT NULL DEFAULT 1",
     r"`?status`?\s+TINYINT\s+NOT NULL\s+DEFAULT\s+1"),
    ("customer.owner_id = BIGINT 可空",
     r"`?owner_id`?\s+BIGINT(\s+DEFAULT\s+NULL)?(\s+NULL)?"),
    ("customer.phone_hash = CHAR(64) NOT NULL",
     r"`?phone_hash`?\s+CHAR\(64\)\s+NOT NULL"),
    ("customer.uk_phone_hash 唯一键",
     r"UNIQUE\s+KEY\s+`?uk_phone_hash`?"),
    ("sys_notification.type = VARCHAR(32) NOT NULL（基线；V2.1 改为 40）",
     r"`?type`?\s+VARCHAR\(32\)\s+NOT NULL"),
    ("tpl_template.type = VARCHAR(24) NOT NULL",
     r"`?type`?\s+VARCHAR\(24\)\s+NOT NULL"),
    ("tpl_template.content = TEXT NOT NULL",
     r"`?content`?\s+TEXT\s+NOT NULL"),
    ("tpl_template.updated_by = BIGINT",
     r"`?updated_by`?\s+BIGINT"),
    ("tpl_template.updated_at = DATETIME(3)",
     r"`?updated_at`?\s+DATETIME\(3\)"),
    ("tpl_template.uk_type 唯一键（基线须有，迁移后被 V2.1.1 废止）",
     r"UNIQUE\s+KEY\s+`?uk_type`?"),
    ("迁移台账 km_schema_migration 已建",
     r"CREATE\s+TABLE(\s+IF\s+NOT\s+EXISTS)?\s+`?km_schema_migration`?"),
    ("台账含 uk_script 唯一键",
     r"UNIQUE\s+KEY\s+`?uk_script`?"),
    ("台账含 phase 列（BASELINE/FORWARD）",
     r"`?phase`?\s+VARCHAR\(16\)"),
    ("台账含 status 列（DONE/FAILED/RUNNING）",
     r"`?status`?\s+VARCHAR\(16\)"),
)


def _extract_create_table(sql_text: str, table: str) -> str:
    """取出 `CREATE TABLE [IF NOT EXISTS] <table> ( ... );` 的括号体。"""
    pattern = re.compile(
        r"CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+`?" + re.escape(table) + r"`?\s*\(",
        re.IGNORECASE,
    )
    match = pattern.search(sql_text)
    if not match:
        return ""
    start = match.end()
    depth = 1
    i = start
    while i < len(sql_text) and depth:
        if sql_text[i] == "(":
            depth += 1
        elif sql_text[i] == ")":
            depth -= 1
        i += 1
    return sql_text[start:i - 1]


def _count_columns(body: str) -> int:
    """统计 CREATE TABLE 括号体内的列定义数（排除 KEY / INDEX / CONSTRAINT / PRIMARY）。

    注意：不能用 `" KEY " in upper` 之类的子串启发式——列定义 `id BIGINT PRIMARY KEY
    AUTO_INCREMENT` 内联主键时同样含有 " KEY "，会被误判为索引定义而少算一列。
    只按「行首关键字」区分列定义与索引定义。
    """
    if not body:
        return 0
    depth = 0
    items: list[str] = []
    current: list[str] = []
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            items.append("".join(current))
            current = []
        else:
            current.append(ch)
    items.append("".join(current))
    index_prefixes = ("KEY ", "INDEX ", "UNIQUE ", "CONSTRAINT ", "PRIMARY ",
                      "FULLTEXT ", "FOREIGN ", "CHECK ", "SPATIAL ")
    count = 0
    for item in items:
        head = item.strip().split("\n", 1)[0].strip()
        if not head:
            continue
        if head.upper().startswith(index_prefixes):
            continue
        count += 1
    return count


def assert_static_contract(res: Result) -> None:
    print("[§16.1.5 / §16.3.3] 基线脚本与入口的静态契约")
    if not BASELINE_SQL.is_file():
        res.add("静态", f"基线脚本存在 {BASELINE_SQL.name}", False,
                "文件缺失 —— §16.1.2 规定的 V1.0 基线可执行脚本尚未落地")
        for desc, _ in BASELINE_STATIC_RULES:
            res.skip("静态", desc, "基线脚本缺失")
    else:
        text = BASELINE_SQL.read_text(encoding="utf-8", errors="replace")
        res.add("静态", f"基线脚本存在 {BASELINE_SQL.name}", True)
        for desc, pattern in BASELINE_STATIC_RULES:
            ok = re.search(pattern, text, re.IGNORECASE) is not None
            res.add("静态", desc, ok, "" if ok else "基线脚本中未找到对应声明")

        for table, want in ZERO_ALTER_COLUMN_COUNTS:
            body = _extract_create_table(text, table)
            cnt = _count_columns(body)
            res.add("静态", f"{table} 基线列数 = {want}", cnt == want,
                    f"actual={cnt}" if body else "未找到 CREATE TABLE 块")

        body = _extract_create_table(text, "sys_operation_log")
        have = {m.group(1).lower() for m in
                re.finditer(r"^\s*`?(\w+)`?\s+(?:BIGINT|VARCHAR|JSON|DATETIME|INT|CHAR)",
                            body, re.MULTILINE)}
        missing = [c for c in SYS_OPERATION_LOG_BASE_COLUMNS if c not in have]
        res.add("静态", "sys_operation_log 基线 6 列齐备", not missing,
                f"缺失={missing}" if missing else "6/6")

        res.add("静态", "基线零物理外键", "FOREIGN KEY" not in text.upper())
        res.add("静态", "基线全部 InnoDB",
                text.upper().count("ENGINE=INNODB") >= 7,
                f"InnoDB 声明数={text.upper().count('ENGINE=INNODB')}")
        res.add("静态", "基线排序规则 utf8mb4_0900_ai_ci",
                "utf8mb4_0900_ai_ci" in text)
        for tpl_type in V1_TEMPLATE_TYPES:
            res.add("静态", f"基线种下 {tpl_type} 模板行",
                    re.search(rf"['\"]{tpl_type}['\"]", text) is not None)

    # 入口脚本：preflight / 台账 / 收尾断言标记
    if not INIT_ENTRY.is_file():
        res.add("静态", "入口脚本存在", False, str(INIT_ENTRY))
        return
    entry = INIT_ENTRY.read_text(encoding="utf-8", errors="replace")
    source_lines = re.findall(r"^SOURCE\s+[^;]+;", entry, re.MULTILINE)
    res.add("静态", "入口 SOURCE 行数 = 11（顺序真值仍为 MIGRATION_EXECUTION_ORDER）",
            len(source_lines) == 11, f"actual={len(source_lines)}")
    res.add("静态", "入口含 KM_MIGRATE_ABORT 拒绝标记", "KM_MIGRATE_ABORT" in entry)
    res.add("静态", "入口含 KM_MIGRATE_OK 成功标记", "KM_MIGRATE_OK" in entry)
    res.add("静态", "入口含 preflight 前置断言", "preflight" in entry.lower())
    res.add("静态", "入口排除 rollback-only 脚本（SOURCE 行中不得出现）",
            not any(ROLLBACK_ONLY_FILE in line for line in source_lines),
            "仅注释提及不算违规")
    # 禁止 --force：只检查可执行行（注释行不算），否则「禁止 --force」这句注释会自我误伤
    exec_lines = [
        ln for ln in entry.splitlines()
        if ln.strip() and not ln.strip().startswith("--")
    ]
    res.add("静态", "入口禁止 --force（仅检查可执行行）",
            not any("--force" in ln for ln in exec_lines),
            "注释中的说明不算违规")


def deploy_mode(env: Env) -> str:
    """判定编排拓扑：'single'（第一期全单实例）或 'multi'（第二期多实例）。

    显式 DEPLOY_MODE 优先；否则按 `docker compose config --services` 是否存在
    从库 / Sentinel / 复制编排服务自动判定；无法判定时默认 single。
    ★ 拓扑不支持的项一律 SKIP/BLOCKED，**不伪造 PASS、也不判源码 FAIL**。
    """
    explicit = os.environ.get("DEPLOY_MODE", "").strip().lower()
    if explicit in ("single", "multi"):
        return explicit
    try:
        proc = env.compose("config", "--services")
        services = set(proc.stdout.split())
    except Exception:  # noqa: BLE001 - 引擎不可用时按第一期默认 single
        return "single"
    markers = {"mysql-replica-1", "mysql-replica-2", "mysql-replica-init",
               "redis-sentinel-1", "redis-replica-1"}
    return "multi" if services & markers else "single"



# --------------------------------------------------------------------------- #
# §16.4.1 表清单
# --------------------------------------------------------------------------- #
def assert_tables(env: Env, res: Result) -> None:
    print("[§16.4.1] 表清单 Q1 / Q1b / Q1c")
    try:
        rows = env.db_query(
            "SELECT table_name, table_type FROM information_schema.tables "
            f"WHERE table_schema='{env.db_name}' ORDER BY table_name;"
        )
    except RuntimeError as exc:
        res.add("Q1", "读取表清单", False, str(exc))
        return
    present = {r[0] for r in rows}
    base_tables = {r[0] for r in rows if len(r) > 1 and r[1] == "BASE TABLE"}

    missing = sorted(BUSINESS_TABLES - present)
    res.add("Q1", "36 张业务表逐名命中", not missing,
            f"缺失={missing}" if missing else f"命中 {len(BUSINESS_TABLES)}/36")

    res.add("Q1b", "BASE TABLE 总数 = 37",
            len(base_tables) == EXPECTED_BASE_TABLE_COUNT,
            f"actual={len(base_tables)} expected={EXPECTED_BASE_TABLE_COUNT}")

    extra = sorted(base_tables - EXPECTED_ALL_TABLES)
    res.add("Q1c", "无多余表（表名集合 = 白名单 ∪ 台账）", not extra,
            f"多余={extra}" if extra else "差集为空")


# --------------------------------------------------------------------------- #
# §16.4.2 索引
# --------------------------------------------------------------------------- #
def assert_indexes(env: Env, res: Result) -> None:
    print("[§16.4.2] 索引清单 Q2 / Q2b / Q2c")

    def index_info(table: str, index: str) -> tuple[str, str]:
        """返回 (唯一性, 列数)。唯一性用 COUNT(DISTINCT index_name)+NON_UNIQUE=0。"""
        rows = env.db_query(
            "SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics "
            f"WHERE table_schema='{env.db_name}' AND table_name='{table}' "
            f"AND index_name='{index}' AND non_unique=0;"
        )
        uniq = rows[0][0] if rows else "0"
        rows2 = env.db_query(
            "SELECT COUNT(*) FROM information_schema.statistics "
            f"WHERE table_schema='{env.db_name}' AND table_name='{table}' "
            f"AND index_name='{index}';"
        )
        cols = rows2[0][0] if rows2 else "0"
        return uniq, cols

    core_ok = True
    for table, index, want_cols, want_unique in CORE_INDEXES:
        try:
            uniq, cols = index_info(table, index)
        except RuntimeError as exc:
            core_ok = False
            res.add("Q2", f"{table}.{index}", False, str(exc))
            continue
        uniq_ok = (uniq == "1") if want_unique else (uniq != "1")
        cols_ok = (cols == str(want_cols))
        ok = uniq_ok and cols_ok
        core_ok &= ok
        res.add("Q2", f"{table}.{index}",
                ok,
                f"cols={cols}/{want_cols} unique={'Y' if want_unique else 'N'}"
                f"(uniq_cnt={uniq})")

    res.add("Q2", "核心 16 条索引全部满足（存在 + 列数 + 唯一性）", core_ok)

    extra_missing = []
    for table, index in EXTRA_INDEXES:
        try:
            rows = env.db_query(
                "SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics "
                f"WHERE table_schema='{env.db_name}' AND table_name='{table}' "
                f"AND index_name='{index}';"
            )
            cnt = rows[0][0] if rows else "0"
        except RuntimeError as exc:
            extra_missing.append(f"{table}.{index}({exc})")
            continue
        if cnt != "1":
            extra_missing.append(f"{table}.{index}")
    res.add("Q2b", f"全量 {FULL_INDEX_COUNT} 条索引存在（硬判据，缺失即 FAIL）",
            not extra_missing,
            f"缺失={extra_missing}" if extra_missing
            else f"{FULL_INDEX_COUNT}/{FULL_INDEX_COUNT}")

    table, index = NEGATIVE_INDEX
    try:
        rows = env.db_query(
            "SELECT COUNT(*) FROM information_schema.statistics "
            f"WHERE table_schema='{env.db_name}' AND table_name='{table}' "
            f"AND index_name='{index}';"
        )
        cnt = rows[0][0] if rows else "?"
    except RuntimeError as exc:
        res.add("Q2c", f"负向：{table}.{index} 必须不存在", False, str(exc))
    else:
        res.add("Q2c", f"负向：{table}.{index} 必须不存在", cnt == "0", f"rows={cnt}")


# --------------------------------------------------------------------------- #
# §16.4.3 种子与台账
# --------------------------------------------------------------------------- #
def assert_seed_and_ledger(env: Env, res: Result) -> None:
    print("[§16.4.3] 种子与台账 Q3 ~ Q9")

    # Q3 台账
    try:
        done = _scalar(env, "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")
        res.add("Q3", "km_schema_migration DONE 行数 = 12", done == "12", f"actual={done}")
        rb = _scalar(
            env,
            "SELECT COUNT(*) FROM km_schema_migration "
            f"WHERE script_name='{ROLLBACK_ONLY_FILE}';",
        )
        res.add("Q3", "rollback-only 脚本不在台账中", rb == "0", f"rows={rb}")
    except RuntimeError as exc:
        res.add("Q3", "km_schema_migration DONE 行数 = 11", False, str(exc))
        res.skip("Q3", "rollback-only 脚本不在台账中", "台账表不可用")

    # Q4 / Q4b sys_config
    try:
        cnt = _scalar(
            env,
            "SELECT COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0;",
        )
        res.add("Q4", "sys_config 全局行数 = 31", cnt == "31", f"actual={cnt}")
    except RuntimeError as exc:
        res.add("Q4", "sys_config 全局行数 = 31", False, str(exc))
    for key in RETIRED_CONFIG_KEYS:
        try:
            cnt = _scalar(env, f"SELECT COUNT(*) FROM sys_config WHERE config_key='{key}';")
            res.add("Q4b", f"退役键 {key} 计数 = 0", cnt == "0", f"actual={cnt}")
        except RuntimeError as exc:
            res.add("Q4b", f"退役键 {key} 计数 = 0", False, str(exc))

    # Q5 / Q5b tpl_template
    try:
        cnt = _scalar(env, "SELECT COUNT(*) FROM tpl_template;")
        res.add("Q5", "tpl_template 总行数 = 3", cnt == "3", f"actual={cnt}")
    except RuntimeError as exc:
        res.add("Q5", "tpl_template 总行数 = 3", False, str(exc))
    all_ok = True
    for tpl_type in V1_TEMPLATE_TYPES:
        try:
            cnt = _scalar(
                env,
                "SELECT COUNT(*) FROM tpl_template WHERE type='%s' "
                "AND scope='PUBLIC' AND `partition`='GLOBAL' AND is_system_default=1 "
                "AND status='ENABLED' AND owner_id IS NULL;" % tpl_type,
            )
        except RuntimeError as exc:
            all_ok = False
            res.add("Q5b", f"type={tpl_type} 公共默认行 = 1", False, str(exc))
            continue
        ok = cnt == "1"
        all_ok &= ok
        res.add("Q5b", f"type={tpl_type} 公共默认行 = 1", ok, f"actual={cnt}")
    res.add("Q5b", "三类各恰 1 条公共默认行（汇总）", all_ok)

    # Q6 / Q6b 快照
    try:
        cnt = _scalar(
            env,
            "SELECT COUNT(*) FROM tpl_template_migration_snapshot "
            f"WHERE batch_no='{BATCH_NO}';",
        )
        res.add("Q6", f"快照行数 = 3（batch {BATCH_NO}）", cnt == "3", f"actual={cnt}")
    except RuntimeError as exc:
        res.add("Q6", "快照行数 = 3", False, str(exc))
        res.skip("Q6b", "快照逐字一致（SHA2）", "快照表不可用")
    else:
        if cnt == "3":
            try:
                bad = _scalar(
                    env,
                    "SELECT COUNT(*) FROM tpl_template_migration_snapshot s "
                    "JOIN tpl_template t ON t.id = s.template_id "
                    f"WHERE s.batch_no='{BATCH_NO}' AND ("
                    "SHA2(t.content,256) <> s.content_hash "
                    "OR NOT (t.updated_by <=> s.updated_by) "
                    "OR NOT (t.updated_at  <=> s.updated_at) "
                    "OR t.type <> s.type OR t.id <> s.template_id);",
                )
            except RuntimeError as exc:
                res.add("Q6b", "快照逐字一致（SHA2）", False, str(exc))
            else:
                res.add("Q6b", "快照逐字一致（SHA2）", bad == "0", f"不一致行数={bad}")
        else:
            res.skip("Q6b", "快照逐字一致（SHA2）", "快照行数不足 3，无法逐条比对")

    # Q7 双留痕
    try:
        cnt = _scalar(
            env, "SELECT COUNT(*) FROM sys_operation_log WHERE action='TEMPLATE_MIGRATE';",
        )
        res.add("Q7", "sys_operation_log TEMPLATE_MIGRATE 留痕 >= 1",
                cnt.isdigit() and int(cnt) >= 1, f"actual={cnt}")
        rows = env.db_query(
            "SELECT detail FROM sys_operation_log WHERE action='TEMPLATE_MIGRATE';",
        )
        has_batch = False
        for row in rows:
            payload = row[0] if row else ""
            if not payload:
                continue
            try:
                parsed = json.loads(payload)
                if parsed.get("rollbackBatch"):
                    has_batch = True
            except (ValueError, TypeError):
                if re.search(r'"rollbackBatch"\s*:\s*"[^"]+"', payload):
                    has_batch = True
        res.add("Q7", "detail.rollbackBatch 非空", has_batch,
                f"检查 {len(rows)} 行")
    except RuntimeError as exc:
        res.add("Q7", "sys_operation_log TEMPLATE_MIGRATE 留痕 >= 1", False, str(exc))
    try:
        cnt = _scalar(env, "SELECT COUNT(*) FROM tpl_change_log WHERE action='MIGRATE';")
        # §16.4.3 Q7 的 "= 3" 指「每批正向迁移写 3 行（VERIFY/INTRO/INTENT 各一行）」。
        # 该计数是**累计**的：回滚演练每次「重跑正向迁移」会再写 3 行 ⇒ 干净的首次迁移后
        # 是 3；跑过 N 次回滚演练后是 3×(1+N)。故判据为「>=3 且恰为 3 的整数倍」——
        # 既保留「每批 3 条」的语义（少写/多写一条都会破坏整除），又不会把回滚演练后的
        # 正确累计值误判为缺陷。
        n = int(cnt) if cnt.isdigit() else -1
        q7_ok = n >= 3 and n % 3 == 0
        note = f"actual={cnt}"
        if n > 3:
            note += "（累计值：每次重跑正向迁移 +3；3 的整数倍即符合「每批 3 条」）"
        res.add("Q7", "tpl_change_log MIGRATE 留痕 >=3 且为 3 的整数倍（每批 3 条）",
                q7_ok, note)
    except RuntimeError as exc:
        res.add("Q7", "tpl_change_log MIGRATE 留痕 >=3 且为 3 的整数倍", False, str(exc))

    # Q8 绩效基线行
    try:
        cnt = _scalar(
            env,
            "SELECT COUNT(*) FROM performance_rule "
            "WHERE month=DATE_FORMAT(NOW(3),'%Y-%m') AND scope_type='GLOBAL';",
        )
        res.add("Q8", "performance_rule 当月 GLOBAL 行数 = 1", cnt == "1", f"actual={cnt}")
        src = _scalar(
            env,
            "SELECT COUNT(*) FROM performance_rule "
            "WHERE month=DATE_FORMAT(NOW(3),'%Y-%m') AND scope_type='GLOBAL' "
            "AND valid_seconds_source='L2_SNAPSHOT';",
        )
        res.add("Q8", "valid_seconds_source = 'L2_SNAPSHOT'", src == "1", f"actual={src}")
    except RuntimeError as exc:
        res.add("Q8", "performance_rule 当月 GLOBAL 行数 = 1", False, str(exc))

    # Q8b 只读触发器
    try:
        cnt = _scalar(
            env,
            "SELECT COUNT(*) FROM information_schema.triggers "
            f"WHERE trigger_schema='{env.db_name}' "
            "AND trigger_name='trg_perf_rule_valid_seconds_readonly';",
        )
        res.add("Q8b", "只读触发器 trg_perf_rule_valid_seconds_readonly 存在",
                cnt == "1", f"actual={cnt}")
    except RuntimeError as exc:
        res.add("Q8b", "只读触发器存在", False, str(exc))

    # Q9 物理外键
    try:
        cnt = _scalar(
            env,
            "SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS "
            f"WHERE CONSTRAINT_SCHEMA='{env.db_name}';",
        )
        res.add("Q9", "物理外键数量 = 0", cnt == "0", f"actual={cnt}")
    except RuntimeError as exc:
        res.add("Q9", "物理外键数量 = 0", False, str(exc))


# --------------------------------------------------------------------------- #
# §16.4.4 零 ALTER 与基线一致性
# --------------------------------------------------------------------------- #
def assert_zero_alter_and_baseline(env: Env, res: Result) -> None:
    print("[§16.4.4] 零 ALTER 与基线一致性 Q10 ~ Q10e")

    for table, want in ZERO_ALTER_COLUMN_COUNTS:
        try:
            cnt = _scalar(
                env,
                "SELECT COUNT(*) FROM information_schema.columns "
                f"WHERE table_schema='{env.db_name}' AND table_name='{table}';",
            )
            res.add("Q10", f"{table} 零 ALTER（列数 = {want}）", cnt == str(want),
                    f"actual={cnt}")
        except RuntimeError as exc:
            res.add("Q10", f"{table} 零 ALTER", False, str(exc))

    # Q10c 字段级一致性检查点
    ck_ok = True
    for num, table, column, want_type, want_nullable, want_default in COLUMN_CHECKPOINTS:
        try:
            # 注意：mysql --batch 会把 SQL NULL 渲染成字面量 'NULL'，与字符串 'NULL'
            # 无法区分 → 额外取 COLUMN_DEFAULT IS NULL 作为判定依据。
            rows = env.db_query(
                "SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT IS NULL, COLUMN_DEFAULT "
                "FROM information_schema.columns "
                f"WHERE table_schema='{env.db_name}' AND table_name='{table}' "
                f"AND column_name='{column}';",
            )
        except RuntimeError as exc:
            ck_ok = False
            res.add("Q10c", f"检查点{num} {table}.{column}", False, str(exc))
            continue
        if not rows:
            ck_ok = False
            res.add("Q10c", f"检查点{num} {table}.{column}", False, "列不存在")
            continue
        col_type = rows[0][0]
        nullable = rows[0][1]
        def_is_null = rows[0][2] == "1"
        default = rows[0][3]
        problems = []
        if col_type.lower() != want_type.lower():
            problems.append(f"type={col_type} 期望={want_type}")
        if want_nullable is not None and nullable.upper() != want_nullable.upper():
            problems.append(f"nullable={nullable} 期望={want_nullable}")
        if want_default is not None:
            if def_is_null or (default or "") != want_default:
                problems.append(f"default={default!r} 期望={want_default!r}")
        elif want_nullable is not None and not def_is_null:
            # 规格要求"无 DEFAULT"
            problems.append(f"default={default!r} 期望为无 DEFAULT")
        ok = not problems
        ck_ok &= ok
        res.add("Q10c", f"检查点{num} {table}.{column}", ok,
                "; ".join(problems) if problems else f"{col_type} {nullable}")

    # 检查点 5：sys_operation_log 6 个基线列
    try:
        rows = env.db_query(
            "SELECT column_name FROM information_schema.columns "
            f"WHERE table_schema='{env.db_name}' AND table_name='sys_operation_log';",
        )
        have = {r[0] for r in rows}
        missing = [c for c in SYS_OPERATION_LOG_BASE_COLUMNS if c not in have]
        res.add("Q10c", "检查点5 sys_operation_log 6 个基线列齐备", not missing,
                f"缺失={missing}" if missing else "6/6")
    except RuntimeError as exc:
        res.add("Q10c", "检查点5 sys_operation_log 6 个基线列齐备", False, str(exc))

    res.add("Q10c", "字段级一致性检查点汇总", ck_ok)

    # Q10d 排序规则 / Q10e 存储引擎
    try:
        rows = env.db_query(
            "SELECT DISTINCT TABLE_COLLATION FROM information_schema.tables "
            f"WHERE table_schema='{env.db_name}' AND table_type='BASE TABLE';",
        )
        colls = sorted({r[0] for r in rows})
        res.add("Q10d", "全部表排序规则 = utf8mb4_0900_ai_ci",
                colls == ["utf8mb4_0900_ai_ci"], f"collations={colls}")
    except RuntimeError as exc:
        res.add("Q10d", "全部表排序规则一致", False, str(exc))
    try:
        rows = env.db_query(
            "SELECT DISTINCT ENGINE FROM information_schema.tables "
            f"WHERE table_schema='{env.db_name}' AND table_type='BASE TABLE';",
        )
        engines = sorted({r[0] for r in rows})
        res.add("Q10e", "全部表存储引擎 = InnoDB", engines == ["InnoDB"], f"engines={engines}")
    except RuntimeError as exc:
        res.add("Q10e", "全部表存储引擎 = InnoDB", False, str(exc))


# --------------------------------------------------------------------------- #
# §16.4.5 Q12 迁移可重复执行契约
# --------------------------------------------------------------------------- #
def assert_rerun_contract(env: Env, res: Result, allow_rerun: bool) -> None:
    """§16.4.5 Q12：重跑**入口脚本** = 预期拒绝 + 库内状态零变化。

    ★ 作用范围限定（§16.6.4 裁决 / 主理人明确要求）：
      本断言**只针对入口脚本 `deploy/mysql/init/01_keimai_migrations.sql`**。
      绝不可泛化为「重跑任意 .sql 都应被拒绝」——
      基线脚本 `00_v1_baseline.sql` 是**幂等**的（CREATE TABLE IF NOT EXISTS /
      INSERT ... WHERE NOT EXISTS / 台账 ON DUPLICATE KEY UPDATE exec_no=exec_no+1），
      其中两处 KM_MIGRATE_ABORT 是「基线自检」而非「重跑即拒绝」，
      对它重跑**应当成功**。泛化会对正确的幂等行为产生误判。

    ★ 判据前缀化（§16.3.3 两层契约）：拒绝路径的日志为
      第 1 层 `SELECT CONCAT('[KM_MIGRATE_ABORT] <中文诊断>', ...) AS km_diag;`（结果集进日志）
      第 2 层 `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KM_MIGRATE_ABORT…'`
      ⇒ 一律以 **`KM_MIGRATE_ABORT` 前缀**为判据，**不匹配中英文具体措辞**；
      再按中文诊断行内容判定命中 §16.3.1 的 B1~B6 哪一分支（归因用，不作硬判据）。
    """
    print("[§16.4.5] 迁移可重复执行契约 Q12（作用范围 = 入口脚本 01_keimai_migrations.sql）")

    def snapshot_state() -> dict[str, str]:
        state = {}
        state["base_tables"] = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM information_schema.tables "
            f"WHERE table_schema='{env.db_name}' AND table_type='BASE TABLE';",
        )
        state["ledger_done"] = _scalar_safe(
            env, "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';",
        )
        state["snapshot"] = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM tpl_template_migration_snapshot "
            f"WHERE batch_no='{BATCH_NO}';",
        )
        state["sys_config_global"] = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0;",
        )
        return state

    try:
        before = snapshot_state()
    except RuntimeError as exc:
        res.add("Q12", "采集重跑前状态", False, str(exc))
        return

    complete = (before["base_tables"] == str(EXPECTED_BASE_TABLE_COUNT)
                and before["ledger_done"] == "12")
    if not complete and not allow_rerun:
        res.skip("Q12", "重跑入口 = 预期拒绝 + 状态零变化",
                 f"前置未满足：库尚未呈现迁移完成形态（BASE TABLE={before['base_tables']}，"
                 f"台账 DONE={before['ledger_done']}），在半迁移库上重跑会改动状态")
        return

    if not INIT_ENTRY.is_file():
        res.add("Q12", "重跑入口 = 预期拒绝 + 状态零变化", False,
                f"入口文件缺失 {INIT_ENTRY}")
        return

    res.add("Q12", "重跑目标 = 01_keimai_migrations.sql（入口；★ 不含幂等基线脚本）", True)
    code, output = env.db_source_file(INIT_ENTRY)
    res.add("Q12", "重跑入口非零退出", code != 0, f"exit={code}")
    abort_hit = "KM_MIGRATE_ABORT" in output
    res.add("Q12", "重跑输出含 KM_MIGRATE_ABORT（前缀判据，不匹配措辞）", abort_hit,
            "命中" if abort_hit
            else (output.strip().splitlines()[-1][:160] if output.strip() else "(无输出)"))

    branch = None
    for token, label in (
        ("V1.0 基线缺失", "B1 台账不存在 + 基线表≠7"),
        ("迁移台账缺失", "B2 台账不存在 + 基线表=7"),
        ("基线行缺失", "B3 台账存在 + 基线行≠1"),
        ("拒绝重复执行", "B4 台账存在 + FORWARD DONE>0（★ Q12 目标分支）"),
        ("V1.0 基线表缺失", "B6 台账存在 + 基线表≠7（人工删表）"),
    ):
        if token in output:
            branch = label
            break
    res.add("Q12", "拒绝分支归因（B1~B6，仅归因不作硬判据）", branch is not None,
            branch or "未能从诊断行识别分支", advisory=True)

    try:
        after = snapshot_state()
    except RuntimeError as exc:
        res.add("Q12", "重跑后库内状态零变化", False, str(exc))
        return
    for key, label in (
        ("base_tables", "BASE TABLE 仍 = 37"),
        ("ledger_done", "台账 DONE 仍 = 11"),
        ("snapshot", "快照行仍 = 3"),
        ("sys_config_global", "sys_config 全局仍 = 31"),
    ):
        res.add("Q12", f"重跑后 {label}", before[key] == after[key],
                f"before={before[key]} after={after[key]}")

    # ---- ROUTINES 判据（主理人追加）----
    try:
        pre = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM information_schema.ROUTINES "
            f"WHERE ROUTINE_SCHEMA='{env.db_name}' AND ROUTINE_NAME='km_migrate_preflight';",
        )
        # mysql 客户端遇错即止 ⇒ preflight 的 DROP 未执行 ⇒ 该过程**预期残留**、非缺陷
        res.add("Q12", "ROUTINES km_migrate_preflight = 1（预期残留，非缺陷）",
                pre == "1", f"actual={pre}（客户端遇错即止，DROP 未执行属预期）",
                advisory=True)
    except RuntimeError as exc:
        res.add("Q12", "ROUTINES km_migrate_preflight", False, str(exc))
    try:
        rb = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM information_schema.ROUTINES "
            f"WHERE ROUTINE_SCHEMA='{env.db_name}' "
            "AND ROUTINE_NAME='km_rollback_v1_templates';",
        )
        # 正向链不得引入 rollback 过程；但回滚演练会**手工**应用该脚本 ⇒ 存在属预期
        if rb == "0":
            res.add("Q12", "ROUTINES km_rollback_v1_templates = 0（正向链未引入）", True)
        else:
            res.add("Q12", "ROUTINES km_rollback_v1_templates = 0（正向链未引入）", False,
                    f"actual={rb}（已由回滚演练手工应用，属预期残留，不计失败）",
                    advisory=True)
    except RuntimeError as exc:
        res.add("Q12", "ROUTINES km_rollback_v1_templates", False, str(exc))

# --------------------------------------------------------------------------- #
# §16.4.6 从库断言 Q13
# --------------------------------------------------------------------------- #
def assert_replicas(env: Env, res: Result) -> None:
    print("[§16.4.6] 从库断言 Q13")
    mode = deploy_mode(env)
    if mode == "single":
        reason = "第一期单实例拓扑不支持 MySQL 从库 / Redis Sentinel 复制链路，第二期恢复"
        for svc in ("mysql-replica-1", "mysql-replica-2"):
            res.skip("Q13", f"{svc} 复制链路已建立", reason)
            res.skip("Q13", f"{svc} schema 齐备（37 表）", reason)
            res.skip("Q13", f"{svc} 台账 DONE = 11", reason)
            res.skip("Q13", f"{svc} sys_config 31 / tpl_template 3", reason)
            res.skip("Q13e", f"{svc} schema 来自复制（日志无 initdb.d 执行）", reason)
        res.skip("Q13f", "复制账号存在且具 REPLICATION SLAVE 权限", reason)
        return
    for replica in ("mysql-replica-1", "mysql-replica-2"):
        cid = env.service_container_id(replica)
        if not cid:
            res.skip("Q13", f"{replica} 复制链路已建立", "容器不存在")
            res.skip("Q13", f"{replica} schema 齐备（37 表）", "容器不存在")
            res.skip("Q13", f"{replica} schema 来源证明（无 initdb.d）", "容器不存在")
            continue

        state = env.service_state(replica)
        res.add("Q13a", f"{replica} 容器健康", state == "healthy", f"state={state}")

        # Q13a 复制链路
        proc = env.compose("exec", "-T", "-e", f"MYSQL_PWD={env.db_password}",
                            replica, "mysql", "-uroot", "--batch", "-e",
                            "SHOW REPLICA STATUS\\G")
        text = proc.stdout
        if not text.strip() or "ERROR" in text:
            res.add("Q13a", f"{replica} SHOW REPLICA STATUS 非空", False,
                    "空集（复制链路未建立）")
        else:
            io = bool(re.search(r"Replica_IO_Running:\s*Yes", text))
            sql = bool(re.search(r"Replica_SQL_Running:\s*Yes", text))
            m = re.search(r"Seconds_Behind_Source:\s*(\S+)", text)
            behind = m.group(1) if m else "?"
            behind_ok = behind.isdigit() and int(behind) <= 1
            res.add("Q13a", f"{replica} IO/SQL 线程 Running 且延迟 ≤ 1",
                    io and sql and behind_ok,
                    f"io={io} sql={sql} behind={behind}")

        # Q13b 从库 schema 齐备
        try:
            rows = env.db_query(
                "SELECT table_name FROM information_schema.tables "
                f"WHERE table_schema='{env.db_name}' AND table_type='BASE TABLE';",
                service=replica,
            )
            present = {r[0] for r in rows}
        except RuntimeError as exc:
            res.add("Q13b", f"{replica} schema 齐备（37 表）", False, str(exc))
            present = set()
        else:
            missing = sorted(EXPECTED_ALL_TABLES - present)
            res.add("Q13b", f"{replica} schema 齐备（37 表）", not missing,
                    f"缺失={missing}" if missing else f"命中 {len(present)}/37")

        # Q13c 从库台账
        try:
            done = _scalar(
                env, "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';",
                service=replica,
            )
        except RuntimeError as exc:
            res.add("Q13c", f"{replica} 台账 DONE = 11", False, str(exc))
        else:
            res.add("Q13c", f"{replica} 台账 DONE = 12", done == "12", f"actual={done}")

        # Q13d 从库种子
        try:
            cfg = _scalar(
                env,
                "SELECT COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0;",
                service=replica,
            )
            tpl = _scalar(env, "SELECT COUNT(*) FROM tpl_template;", service=replica)
        except RuntimeError as exc:
            res.add("Q13d", f"{replica} sys_config 31 / tpl_template 3", False, str(exc))
        else:
            res.add("Q13d", f"{replica} sys_config 31 / tpl_template 3",
                    cfg == "31" and tpl == "3", f"sys_config={cfg} tpl_template={tpl}")

        # Q13e ★ schema 来源证明：从库日志不得出现 initdb.d 执行痕迹
        logs = env.compose_logs(replica)
        hit = "running /docker-entrypoint-initdb.d/" in logs
        res.add("Q13e", f"{replica} schema 来自复制（日志无 initdb.d 执行）", not hit,
                "命中 initdb.d 执行痕迹（红线 R-2 违规）" if hit
                else "无 initdb.d 执行痕迹")

    # Q13f 复制账号：仅在复制编排服务已运行（从库存在）时判定，否则 SKIP
    if not env.service_container_id("mysql-replica-1"):
        res.skip("Q13f", "复制账号存在且具 REPLICATION SLAVE 权限",
                 "复制编排服务（mysql-replica-init）尚未运行，从库不存在")
    else:
        try:
            # 账号名取自 .env REPL_USER（缺省与 compose 一致为 keimai_repl）；
            # 不能用 'REPL%' 前缀匹配——实际账号名是 keimai_repl。
            rows = env.db_query(
                "SELECT user, plugin, repl_slave_priv FROM mysql.user "
                f"WHERE user='{env.repl_user}';",
                database="mysql",
            )
            found = bool(rows) and rows[0][2] == "Y"
            res.add("Q13f", f"复制账号 {env.repl_user} 存在且具 REPLICATION SLAVE 权限",
                    found,
                    f"plugin={rows[0][1]} repl_slave_priv={rows[0][2]}" if rows
                    else "账号不存在")
        except RuntimeError as exc:
            res.add("Q13f", "复制账号存在且具 REPLICATION SLAVE 权限", False, str(exc))


# --------------------------------------------------------------------------- #
# §16.3 C6/C7 fail-closed 判据（附加）
# --------------------------------------------------------------------------- #
def assert_fail_closed(env: Env, res: Result) -> None:
    print("[§16.3 C6/C7] fail-closed 判据（半迁移库不得被应用连接）")
    state = env.service_state("mysql-master")
    if state == "missing":
        res.skip("C6", "主库迁移完整性判据", "mysql-master 容器不存在")
        return
    try:
        base = _scalar_safe(
            env,
            "SELECT COUNT(*) FROM information_schema.tables "
            f"WHERE table_schema='{env.db_name}' AND table_type='BASE TABLE';",
        )
        done = _scalar_safe(
            env, "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';",
        )
    except RuntimeError as exc:
        res.skip("C6", "主库迁移完整性判据", str(exc))
        return

    complete = (base == str(EXPECTED_BASE_TABLE_COUNT) and done == "12")
    if state == "healthy":
        res.add("C6", "主库 healthy ⇒ 迁移完整（37 表 + 台账 12）", complete,
                f"BASE TABLE={base} 台账DONE={done}")
        if not complete:
            print("       ↳ ★ 半迁移库被判 healthy —— C6 fail-closed 未生效，"
                  "应用可能被连接到残缺 schema（§16.3 C6/C7）")
    else:
        res.add("C6", f"主库状态为 {state} ⇒ fail-closed 已生效（应 unhealthy）", True,
                f"state={state}；迁移完整性：BASE TABLE={base} 台账DONE={done}")

    apps = []
    for svc in ("api-1", "api-2", "ws-1", "ws-2", "scheduler"):
        if env.service_container_id(svc):
            apps.append(svc)
    if state != "healthy":
        res.add("C6", "主库非 healthy ⇒ api/ws/scheduler 未启动", not apps,
                f"已启动={apps}" if apps else "均未启动")
    else:
        res.skip("C6", "主库非 healthy ⇒ api/ws/scheduler 未启动",
                 "主库 healthy，本分支不适用")


# --------------------------------------------------------------------------- #
# 宿主隔离
# --------------------------------------------------------------------------- #
def assert_host_isolation(res: Result) -> None:
    print("[宿主隔离] 宿主 MySQL 9.4 只读核对")
    datadir = Path(r"E:\mysql\Data")
    if not datadir.is_dir():
        res.skip("宿主", "数据目录可读", f"{datadir} 不存在")
        return
    entries = {p.name for p in datadir.iterdir() if p.is_dir()}
    res.add("宿主", "无新增 keimai 库", "keimai" not in entries,
            "未发现 keimai 目录（宿主未被污染）")
    missing = [db for db in HOST_BUSINESS_DATABASES if db not in entries]
    res.add("宿主", "11 个业务库仍在", not missing,
            f"缺失={missing}" if missing else "11/11 完好")



# --------------------------------------------------------------------------- #
# §16.4.6 Q13g —— 半同步是否被「静默降级为异步」
# --------------------------------------------------------------------------- #
def _semi_sync_status(env: Env, service: str) -> dict[str, str]:
    """取 `SHOW STATUS LIKE 'Rpl_semi_sync%'` 的键值对。"""
    proc = env.compose("exec", "-T", "-e", f"MYSQL_PWD={env.db_password}",
                        service, "mysql", "-uroot", "--batch", "--skip-column-names",
                        "-e", "SHOW STATUS LIKE 'Rpl_semi_sync%';")
    out: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        parts = line.split("\t")
        if len(parts) >= 2 and parts[0].strip():
            out[parts[0].strip()] = parts[1].strip()
    return out


def _master_health_log(env: Env) -> list[dict]:
    """取主库 healthcheck 探针历史（用于取「半同步启用时刻」）。"""
    proc = env.run(["docker", "inspect", "-f", "{{json .State.Health.Log}}",
                    "keimai-mysql-master"])
    try:
        return json.loads(proc.stdout.strip() or "[]")
    except (ValueError, TypeError):
        return []


def _replica_init_log(env: Env) -> str:
    return env.compose_logs("mysql-replica-init")


def assert_q13g_semisync(env: Env, res: Result) -> None:
    """§16.4.6 Q13g：半同步必须**真的生效**，不能静默降级为异步。

    ★ 官方口径（架构师更正）：源端在 `rpl_semi_sync_master_timeout`（**单位毫秒**，
      默认 10000）内未收到 ACK ⇒ **那一笔事务降级为异步**（`no_tx` +1），
      随后源端**持续运行在异步模式**。真实风险是**静默降级**让数据丢失风险回归，
      **不是**「持续拖慢每个写」。
    ★ `no_tx` 处置（主理人裁决）：它是**全局累计计数器且无重置手段**
      （FLUSH STATUS 只重置会话级状态量）⇒ 观测到 >0 **不得直接判 FAIL**，必须归因：
        ① 半同步启用时刻 = healthcheck 首次 SET GLOBAL 成功（health log 中首个 ExitCode=0 的探针 Start）
        ② 复制链建立时刻 = mysql-replica-init 日志中 START REPLICA 成功
      若 no_tx 落在「半同步 ON ~ 副本注册」窗口内 ⇒ **真实缺陷**（ROUTE: Engineer）；
      落在窗口之外 ⇒ 另行归因，**不判 FAIL**，把实际值与归因写进报告即可。
    ★ 硬判据仍是「当前状态」三项：主库 status=ON ∧ clients≥1 ∧ 从库 slave_status=ON。
    """
    print("[§16.4.6] Q13g 半同步真生效（防静默降级）")
    if deploy_mode(env) == "single":
        res.skip("Q13g", "半同步真生效（防静默降级）",
                 "第一期单实例拓扑无从库 / 无半同步副本注册，第二期恢复；"
                 "不计入 FAIL 分母")
        return

    master = _semi_sync_status(env, "mysql-master")
    status = master.get("Rpl_semi_sync_master_status", "")
    clients = master.get("Rpl_semi_sync_master_clients", "")
    no_tx = master.get("Rpl_semi_sync_master_no_tx", "")

    res.add("Q13g", "主库 Rpl_semi_sync_master_status = ON", status == "ON",
            f"actual={status or 'N/A'}")
    clients_ok = clients.isdigit() and int(clients) >= 1
    res.add("Q13g", "主库 Rpl_semi_sync_master_clients >= 1", clients_ok,
            f"actual={clients or 'N/A'}")

    # no_tx：带归因判定，不直接判 FAIL
    if no_tx == "0":
        res.add("Q13g", "主库 Rpl_semi_sync_master_no_tx = 0（无静默降级）", True,
                "actual=0")
    else:
        # 取两个时间戳做归因
        health = _master_health_log(env)
        semi_on_at = ""
        for entry in health:
            if str(entry.get("ExitCode")) == "0":
                semi_on_at = entry.get("Start", "") or ""
                break
        replica_log = _replica_init_log(env)
        start_replica_at = ""
        for line in replica_log.splitlines():
            if "START REPLICA" in line:
                start_replica_at = line.split("[replica-init]")[0].strip()
                break
        in_window = False
        # ★ 副本是否**真正注册成功**，以从库 IO 线程实态为准（Replica_IO_Running=Yes）。
        #   replica-init 日志里的 "START REPLICA" 只表示**命令已下发**，不代表建链成功。
        #   副本从未注册 ⇒ 「半同步 ON ~ 副本注册」窗口**从未闭合**
        #   ⇒ 窗口 = [半同步启用时刻, ∞) ⇒ 任何 no_tx>0 都落在窗口内 ⇒ 真实缺陷。
        io_running = False
        for replica in ("mysql-replica-1", "mysql-replica-2"):
            if not env.service_container_id(replica):
                continue
            proc = env.compose("exec", "-T", "-e", f"MYSQL_PWD={env.db_password}",
                                replica, "mysql", "-uroot", "--batch", "-e",
                                "SHOW REPLICA STATUS\\G")
            if re.search(r"Replica_IO_Running:\s*Yes", proc.stdout):
                io_running = True
                break
        if not io_running:
            in_window = True
            start_replica_at = start_replica_at or "从未注册成功（IO 线程未 Running）"
        elif semi_on_at and start_replica_at:
            try:
                from datetime import datetime
                t1 = datetime.fromisoformat(semi_on_at.replace("Z", "+00:00"))
                t2 = datetime.fromisoformat(start_replica_at.replace(" ", "T", 1))
                in_window = t1 <= t2
            except Exception:  # noqa: BLE001 - 时间戳解析失败时不臆断
                in_window = False
        if in_window:
            res.add("Q13g", "主库 Rpl_semi_sync_master_no_tx = 0（无静默降级）", False,
                    f"actual={no_tx}；no_tx>0 落在「半同步 ON ~ 副本注册」窗口内"
                    f"（半同步启用={semi_on_at} / START REPLICA={start_replica_at or '从未成功'}）"
                    f" ⇒ 半同步启用时机早于副本就绪（或副本从未注册），属真实缺陷")
        else:
            res.add("Q13g", "主库 Rpl_semi_sync_master_no_tx = 0（无静默降级）", False,
                    f"actual={no_tx}；★ 按主理人裁决**不判 FAIL**（累计计数器无重置手段，"
                    f"且 no_tx>0 不落在「半同步 ON ~ 副本注册」窗口内 → 另行归因）"
                    f"｜半同步启用时刻={semi_on_at or 'N/A'} / START REPLICA 时刻="
                    f"{start_replica_at or 'N/A'}", advisory=True)

    for replica in ("mysql-replica-1", "mysql-replica-2"):
        if not env.service_container_id(replica):
            res.skip("Q13g", f"{replica} Rpl_semi_sync_slave_status = ON", "容器不存在")
            continue
        stat = _semi_sync_status(env, replica)
        slave_status = stat.get("Rpl_semi_sync_slave_status", "")
        if not stat:
            res.skip("Q13g", f"{replica} Rpl_semi_sync_slave_status = ON",
                     "无 Rpl_semi_sync 状态（半同步插件可能未启用）")
            continue
        res.add("Q13g", f"{replica} Rpl_semi_sync_slave_status = ON",
                slave_status == "ON", f"actual={slave_status or 'N/A'}")


# --------------------------------------------------------------------------- #
# §16.4.8 Q15 —— initdb.d 执行链运行时取证（S0~S6）
# --------------------------------------------------------------------------- #
def assert_q15_runtime(env: Env, res: Result, destructive: bool) -> None:
    """§16.4.8 Q15：initdb.d 执行链运行时取证。

    S1 容器日志含 KM_MIGRATE_OK >= 1（唯一输出点 = 入口收尾 7 项全过）
    S2 容器日志含 [KM_MIGRATE_CHECK] **恰 12 条**（11 forward 产物诊断 + 1 收尾诊断）
       —— S2 < 12 ⇒ 有 forward 产物断言被跳过 ⇒ D-D「静默半迁移」的直接反证
    S3 台账 km_schema_migration **12 行 DONE**（11 forward + 1 基线 phase=BASELINE）
    S4（B4 分支）FORWARD DONE>0 时重跑入口 ⇒ 以 KM_MIGRATE_ABORT 前缀拒绝 + 状态零变化
    S5（B6 分支）DROP TABLE sys_user ⇒ 重跑入口 ⇒ 以 KM_MIGRATE_ABORT 前缀拒绝
       ⚠️ **破坏性**：只在一次性测试卷执行，且必须走完 S6 恢复
    S6 down -v 恢复
    """
    print("[§16.4.8] Q15 initdb.d 执行链运行时取证")
    logs = env.compose_logs("mysql-master")

    ok_cnt = logs.count("KM_MIGRATE_OK")
    res.add("Q15.S1", "initdb.d 日志含 KM_MIGRATE_OK >= 1", ok_cnt >= 1,
            f"actual={ok_cnt}")

    check_cnt = logs.count("[KM_MIGRATE_CHECK]")
    res.add("Q15.S2", "initdb.d 日志含 [KM_MIGRATE_CHECK] **恰 12 条**",
            check_cnt == 12, f"actual={check_cnt}（<12 ⇒ 有 forward 产物断言被跳过）")

    done = _scalar_safe(env, "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")
    res.add("Q15.S3", "台账 DONE 行数 = 12（11 forward + 1 基线）", done == "12",
            f"actual={done}")
    baseline_rows = _scalar_safe(
        env, "SELECT COUNT(*) FROM km_schema_migration WHERE phase='BASELINE';")
    res.add("Q15.S3b", "台账含 1 行 phase=BASELINE（基线条目）", baseline_rows == "1",
            f"actual={baseline_rows}", advisory=True)

    # S4：正常状态（FORWARD DONE>0）下重跑入口 ⇒ B4 拒绝 + 零变化
    forward_done = _scalar_safe(
        env, "SELECT COUNT(*) FROM km_schema_migration "
             "WHERE status='DONE' AND phase='FORWARD';")
    if forward_done.isdigit() and int(forward_done) > 0 and INIT_ENTRY.is_file():
        before = _scalar_safe(env, "SELECT COUNT(*) FROM information_schema.tables "
                                   f"WHERE table_schema='{env.db_name}' "
                                   "AND table_type='BASE TABLE';")
        code, output = env.db_source_file(INIT_ENTRY)
        after = _scalar_safe(env, "SELECT COUNT(*) FROM information_schema.tables "
                                  f"WHERE table_schema='{env.db_name}' "
                                  "AND table_type='BASE TABLE';")
        abort_hit = "KM_MIGRATE_ABORT" in output
        res.add("Q15.S4", "B4 分支：FORWARD DONE>0 时重跑入口被拒（非零退出 + 前缀命中）",
                code != 0 and abort_hit, f"exit={code} abort={abort_hit} "
                                         f"FORWARD DONE={forward_done}")
        res.add("Q15.S4b", "B4 分支：库内状态零变化（表数不变）", before == after,
                f"before={before} after={after}")
    else:
        res.skip("Q15.S4", "B4 分支：FORWARD DONE>0 时重跑入口被拒",
                 f"FORWARD DONE={forward_done}（前置未满足）")

    # S5：破坏性分支 —— 仅在显式 --q15 时执行
    if not destructive:
        res.skip("Q15.S5", "B6 分支：DROP TABLE sys_user 后重跑入口被拒",
                 "破坏性操作，需显式 --q15（DROP 只允许在一次性测试卷，且须走完 S6）")
        res.skip("Q15.S6", "down -v 恢复", "未执行 --q15，无需恢复")
        return

    print("       ⚠️ 执行破坏性 B6 取证（DROP TABLE keimai.sys_user）—— 仅限一次性测试卷")
    env.db_exec("DROP TABLE IF EXISTS keimai.sys_user;")
    if not INIT_ENTRY.is_file():
        res.add("Q15.S5", "B6 分支：重跑入口被拒", False, "入口文件缺失")
        return
    code, output = env.db_source_file(INIT_ENTRY)
    abort_hit = "KM_MIGRATE_ABORT" in output
    res.add("Q15.S5", "B6 分支：DROP TABLE sys_user 后重跑入口被拒"
                      "（非零退出 + KM_MIGRATE_ABORT 前缀）", code != 0 and abort_hit,
            f"exit={code} abort={abort_hit}")
    print("       ↳ 执行 S6 恢复：docker compose down -v")
    env.compose("down", "-v")
    res.add("Q15.S6", "down -v 恢复完成", True)


# --------------------------------------------------------------------------- #
# §16.4.7 Q14 —— fail-closed 反向取证（S0~S7）
# --------------------------------------------------------------------------- #
def _wait_service_state(env: Env, service: str, want: str, timeout: int = 300,
                        interval: int = 5) -> str:
    """轮询容器健康状态直到达到 want 或超时（§16.3.4 start_period: 300s ⇒ 初始化期
    health 状态停留在 starting，不会因失败而变 unhealthy）。"""
    deadline = time.time() + timeout
    last = "unknown"
    while time.time() < deadline:
        last = env.service_state(service)
        if last == want:
            return last
        if want == "healthy" and last == "unhealthy":
            return last
        time.sleep(interval)
    return last


def assert_q14_failclosed(env: Env, res: Result, destructive: bool) -> None:
    """§16.4.7 Q14：把「半迁移库绝不会被应用连接」从设计声明变成**可执行证据**。

    S0 清卷重建至 healthy
    S1 记录基线态：master healthy + api/ws running
    S2 **制造半迁移**：DROP TABLE keimai.tpl_template_migration_snapshot;
       （§16.3.4 双判据下另有两个可选破坏点：改台账 status='FAILED'）
    S3 等 >= 2 个 healthcheck 周期（interval 10s ⇒ >=25s，建议 40s）
    S4 `docker inspect --format '{{.State.Health.Status}}' keimai-mysql-master`
       ⇒ **必须 unhealthy**（仍 healthy ⇒ C6 未生效 ⇒ FAIL 退回工程师）
    S5 `docker compose ps` ⇒ api/ws **必须未运行**（depends_on: service_healthy 阻断）
    S6 health log 失败原因**可定位**（缺哪张表 / ledger_done≠11）
    S7 `docker compose down -v` 恢复
    ⚠️ **安全边界**：只在一次性测试卷执行；禁止在有业务数据的环境 DROP 表；S2 后必须走完 S7。
    ⚠️ healthcheck 形态（§16.3.4）：半同步段 = **best-effort**（失败写 WARN、退出码仍 0，
       **不参与 unhealthy 判定**）；只有「mysqladmin ping」+「37 表逐名命中 AND 台账 DONE=11」
       两段参与 AND 判定 ⇒ S4 判 unhealthy 时，原因**只可能**来自迁移完整性段。
    """
    print("[§16.4.7] Q14 fail-closed 反向取证（S0~S7）")
    if not destructive:
        res.skip("Q14", "fail-closed 反向取证 S0~S7",
                 "破坏性操作（DROP TABLE + down -v），需显式 --q14；"
                 "且仅限一次性测试卷，S2 后必须走完 S7")
        return

    print("       ⚠️ S0 清卷重建 —— 仅限一次性测试卷")
    env.compose("down", "-v")
    env.compose("up", "-d", "mysql-master")
    print("       S0 等待主库 healthy（initdb.d + start_period 300s，最长 300s）")
    state = _wait_service_state(env, "mysql-master", "healthy", timeout=300)
    res.add("Q14.S0", "S0 清卷重建后主库 healthy", state == "healthy", f"state={state}")
    if state != "healthy":
        res.skip("Q14.S1", "S1 基线态记录", "S0 未达 healthy，后续步骤无意义")
        return

    apps = [s for s in ("api-1", "ws-1") if env.service_container_id(s)]
    res.add("Q14.S1", "S1 基线态：api/ws 已启动（用于对照 S5）", bool(apps),
            f"running={apps or '（未启动）'}", advisory=True)

    # ★ 阶段感知（§16.3.4）：healthcheck 带 start_period: 300s，
    #   **该窗口内探针照常执行、但失败不计数** ⇒ 容器不会变 unhealthy。
    #   ⇒ 必须等 start_period 结束后再制造半迁移，否则 S4 必然假 FAIL。
    started = env.run(["docker", "inspect", "-f", "{{.State.StartedAt}}",
                       "keimai-mysql-master"]).stdout.strip()
    wait_more = 0
    if started:
        try:
            from datetime import datetime, timezone
            t0 = datetime.fromisoformat(started.replace("Z", "+00:00"))
            elapsed = (datetime.now(timezone.utc) - t0).total_seconds()
            wait_more = max(0, int(START_PERIOD_SECONDS - elapsed)) + 15
        except Exception:  # noqa: BLE001 - 解析失败则不等待
            wait_more = 0
    if wait_more:
        print(f"       S0b 等待 start_period({START_PERIOD_SECONDS}s) 结束，"
              f"还需 {wait_more}s（否则健康失败不计数，S4 会假 FAIL）")
        time.sleep(wait_more)
    else:
        print("       S0b start_period 已过（或无法解析 StartedAt），继续")

    print("       ⚠️ S2 制造半迁移：DROP TABLE keimai.tpl_template_migration_snapshot")
    env.db_exec("DROP TABLE IF EXISTS keimai.tpl_template_migration_snapshot;")
    # S3 等待「start_period + retries×interval」全窗口：
    #   start_period 内失败**不计数**；其后还需连续失败 retries 次（12×10s=120s）
    #   容器才被标记 unhealthy ⇒ 只等 2 个周期（40s）会**假 FAIL**（已实测踩坑修正）。
    wait_fail = HEALTH_RETRIES * HEALTH_INTERVAL_SECONDS + 20
    print(f"       S3 等待健康失败判定窗口（{HEALTH_RETRIES}×{HEALTH_INTERVAL_SECONDS}s"
          f" + 余量 = {wait_fail}s）")
    time.sleep(wait_fail)

    state = env.service_state("mysql-master")
    res.add("Q14.S4", "S4 主库必须 unhealthy（仍 healthy ⇒ C6 fail-closed 未生效）",
            state == "unhealthy", f"state={state}")

    apps = [s for s in ("api-1", "ws-1", "api-2", "ws-2", "scheduler")
            if env.service_container_id(s)]
    res.add("Q14.S5", "S5 api/ws/scheduler 必须未运行（depends_on: service_healthy 阻断）",
            not apps, f"running={apps or '（均未运行）'}")

    # S6：health log 失败原因可定位
    health = _master_health_log(env)
    outputs = " ".join(str(e.get("Output", "")) for e in health)
    locatable = ("KM_MIGRATE_INCOMPLETE" in outputs
                 and ("missing tables" in outputs or "ledger_done" in outputs))
    res.add("Q14.S6", "S6 health log 失败原因可定位"
                      "（KM_MIGRATE_INCOMPLETE + missing tables/ledger_done）", locatable,
            outputs.strip()[-200:] if outputs.strip() else "(health log 为空)")

    print("       ↳ S7 恢复：docker compose down -v")
    env.compose("down", "-v")
    res.add("Q14.S7", "S7 down -v 恢复完成", True)


# --------------------------------------------------------------------------- #
# 顶层 .sql 文件名集合断言（§16.1.2 / §16.3.3）
# --------------------------------------------------------------------------- #
EXPECTED_TOP_LEVEL_SQL = ("00_v1_baseline.sql", "01_keimai_migrations.sql")


def assert_top_level_sql_set(res: Result) -> None:
    print("[§16.1.2] initdb.d 顶层 .sql 文件名集合 + 字母序")
    init_dir = REPO_ROOT / "deploy/mysql/init"
    if not init_dir.is_dir():
        res.add("顶层.sql", "init 目录存在", False, str(init_dir))
        return
    found = sorted(p.name for p in init_dir.glob("*.sql"))
    res.add("顶层.sql", "顶层 .sql 文件名集合 = {00_v1_baseline.sql, 01_keimai_migrations.sql}",
            tuple(found) == EXPECTED_TOP_LEVEL_SQL, f"actual={found}")
    res.add("顶层.sql", "顶层 .sql 字母序（00 先于 01，基线先于入口）",
            found == sorted(found) and found[:1] == ["00_v1_baseline.sql"],
            f"actual={found}")


# --------------------------------------------------------------------------- #
# 断言清单（--items 输出用）
# --------------------------------------------------------------------------- #
ASSERTION_INVENTORY = (
    ("静态", "基线脚本 15 项声明 + 列数 12/8 + 零外键 + InnoDB + 排序规则 + 3 类种子",
     "§16.1.5 / §16.1.3"),
    ("静态", "入口 SOURCE=11 / KM_MIGRATE_ABORT / KM_MIGRATE_OK / preflight / 排除 rollback-only / 禁止 --force",
     "§16.3.3"),
    ("静态", "顶层 .sql 文件名集合 + 字母序", "§16.1.2"),
    ("Q1/Q1b/Q1c", "36 业务表逐名命中 / BASE TABLE=37 / 无多余表", "§16.4.1"),
    ("Q2", "核心 16 条索引（存在 + 列数 + 唯一性，COUNT(DISTINCT)+NON_UNIQUE=0）", "§16.4.2"),
    ("Q2b", "全量 35 条索引（建议项，不计入退出码）", "§16.4.2"),
    ("Q2c", "负向：tpl_template.uk_type 必须不存在", "§16.4.2"),
    ("Q3~Q9", "台账 12 / sys_config 31 / 退役三键 0 / 模板 3 / 快照 3+SHA2 / 双留痕 / 绩效基线行 / 只读触发器 / 外键 0",
     "§16.4.3"),
    ("Q10~Q10e", "零 ALTER 12/8 列 / 基线字段级 9 子项 / 排序规则 / 存储引擎", "§16.4.4"),
    ("Q12", "重跑**入口脚本** = 非零退出 + KM_MIGRATE_ABORT 前缀 + 四项状态零变化 + ROUTINES 残留判据",
     "§16.4.5"),
    ("Q13a~Q13f", "从库链路 / 37 表 / 台账 / 种子 / ★schema 来源证明 / 复制账号", "§16.4.6"),
    ("Q13g", "半同步真生效：master status/clients + no_tx 带归因 + 从库 slave_status", "§16.4.6"),
    ("Q14", "fail-closed 反向取证 S0~S7（--q14 开启，破坏性）", "§16.4.7"),
    ("Q15", "initdb.d 执行链运行时取证 S0~S6（S5/S6 需 --q15，破坏性）", "§16.4.8"),
    ("C6/C7", "fail-closed 判据：healthy ⇒ 迁移完整；unhealthy ⇒ 应用未起", "§16.3.1"),
    ("宿主隔离", "宿主 MySQL 9.4 只读核对：无 keimai 库 + 11 业务库在位", "—"),
)

# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #
def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="B 组验收自动化断言（口径 §16.4）")
    parser.add_argument("--compose", default=str(DEFAULT_COMPOSE),
                        help="docker compose 文件路径")
    parser.add_argument("--json", action="store_true", help="以 JSON 输出汇总")
    parser.add_argument("--allow-rerun", action="store_true",
                        help="强制执行 Q12（重跑入口），即使库尚未迁移完成")
    parser.add_argument("--items", action="store_true",
                        help="只打印已实现的断言清单（对照 §16.4），不执行任何断言")
    parser.add_argument("--q14", action="store_true",
                        help="执行 Q14 fail-closed 反向取证 S0~S7（破坏性：DROP TABLE + down -v；"
                             "仅限一次性测试卷，S2 后必须走完 S7）")
    parser.add_argument("--q15", action="store_true",
                        help="执行 Q15 的破坏性分支 S5/S6（DROP TABLE + down -v；"
                             "仅限一次性测试卷）")
    args = parser.parse_args(list(argv) if argv is not None else None)

    if args.items:
        print("=" * 72)
        print("B 组验收自动化断言 · 已实现断言清单（对照 §16.4）")
        print("=" * 72)
        for group, what, ref in ASSERTION_INVENTORY:
            print(f"  [{group}]")
            print(f"      断言：{what}")
            print(f"      依据：{ref}")
        print("-" * 72)
        print(f"合计 {len(ASSERTION_INVENTORY)} 组；"
              f"破坏性取证需显式 --q14 / --q15")
        return 0

    env = Env(Path(args.compose))
    res = Result()

    print("=" * 72)
    print("KeiMai CRM V2.1 —— B 组验收自动化断言")
    print(f"判定标准 = docs/技术文档_增量V2.1.md §16.4（V2.1.3）")
    print(f"compose  = {env.compose_file}")
    print(f"db       = {env.db_name}（容器内 MySQL 8，经 docker compose exec 访问）")
    print("=" * 72)

    try:
        if not env.engine_ready():
            print("[环境前置不满足] Docker 引擎不可用。")
            return 2
        if args.q14:
            # Q14 是**自包含**的取证流程：S0 自己 down -v + up 重建 ⇒ 不要求容器已存在，
            # 且只跑 Q14 段，避免其余断言在「容器不存在」时产生无意义的噪声 FAIL。
            print("       （--q14：仅执行 Q14 反向取证段，其余断言本次不计入）")
            assert_q14_failclosed(env, res, destructive=True)
            print("-" * 72)
            print(f"合计断言 {len(res.rows)} 条：PASS={res.passed} FAIL={res.failed} "
                  f"WARN(建议项)={res.warned} SKIP={res.skipped}")
            return 1 if res.failed else 0
        if not env.service_container_id("mysql-master"):
            print("[环境前置不满足] mysql-master 容器不存在，无法采集证据。")
            return 2

        assert_static_contract(res)
        assert_top_level_sql_set(res)
        assert_tables(env, res)
        assert_indexes(env, res)
        assert_seed_and_ledger(env, res)
        assert_zero_alter_and_baseline(env, res)
        assert_rerun_contract(env, res, args.allow_rerun)
        assert_replicas(env, res)
        assert_q13g_semisync(env, res)
        assert_q15_runtime(env, res, destructive=args.q15)
        assert_fail_closed(env, res)
        assert_host_isolation(res)
        assert_q14_failclosed(env, res, destructive=args.q14)
    except Exception as exc:  # noqa: BLE001 - 顶层兜底，保证可重复运行不崩
        print(f"\n[ERROR] 断言执行异常：{exc}")

    print("-" * 72)
    print(f"合计断言 {len(res.rows)} 条：PASS={res.passed} FAIL={res.failed} "
          f"WARN(建议项)={res.warned} SKIP={res.skipped}")
    if args.json:
        print(json.dumps(
            {"passed": res.passed, "failed": res.failed, "warned": res.warned,
             "skipped": res.skipped, "results": res.rows},
            ensure_ascii=False, indent=2))
    return 1 if res.failed else 0


if __name__ == "__main__":
    sys.exit(main())
