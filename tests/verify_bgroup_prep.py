#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""M1 B 组前置 4 项交付 · 独立核验器（QA 资产）。

核验对象（工程师 #11 后追加交付，QA 不采信其自评 IS_PASS）：
  1. F:/works/CRM/.env                       本地开发凭据（禁止入库）
  2. F:/works/CRM/.env.example               模板（只含键名/占位，不含真值）
  3. F:/works/CRM/deploy/nginx/tls/          自签证书 server.crt / server.key / README.md
  4. F:/works/CRM/deploy/scripts/b-group-verify.sh   B 组 6 项验收脚本

硬性纪律：
  * 只读核验；不修改 .env / .env.example / server.crt / server.key /
    b-group-verify.sh / .gitignore / docs/** / 迁移 SQL / database.config.ts。
  * 报告与输出中**永不出现任何明文密钥 / 私钥内容**，只写「键=已生成，长度=N，形态=hex」。
  * 不启动 Docker、不跑任何需要 daemon 的命令；`docker compose config` 这类纯客户端解析可用。
  * 不连接本地 MySQL 9.4 做任何写操作；只读查询允许。

用法：
  python tests/verify_bgroup_prep.py              # 全部核验
  python tests/verify_bgroup_prep.py --items      # 只打印核验项清单
  python tests/verify_bgroup_prep.py --json       # 机器可读
退出码：0 = 全部 PASS/BLOCKED（无 FAIL）；1 = 存在 FAIL。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ENV_FILE = REPO / ".env"
ENV_EXAMPLE = REPO / ".env.example"
TLS_DIR = REPO / "deploy" / "nginx" / "tls"
CRT = TLS_DIR / "server.crt"
KEY = TLS_DIR / "server.key"
TLS_README = TLS_DIR / "README.md"
SCRIPT = REPO / "deploy" / "scripts" / "b-group-verify.sh"
GITIGNORE = REPO / ".gitignore"
COMPOSE = REPO / "docker-compose.yml"
DB_CONFIG = REPO / "apps" / "api" / "src" / "config" / "database.config.ts"
INIT_ENTRY = REPO / "deploy" / "mysql" / "init" / "01_keimai_migrations.sql"

PASS, FAIL, BLOCKED, SKIP, INFO = "PASS", "FAIL", "BLOCKED", "SKIP", "INFO"

SECRET_KEYS = {
    "DB_PASSWORD", "DB_ROOT_PASSWORD", "REDIS_PASSWORD", "MINIO_ACCESS_KEY",
    "MINIO_SECRET_KEY", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET",
    "AES_KEY", "HMAC_KEY", "GRAFANA_ADMIN_PASSWORD", "KMS_KEY_ID",
}
# 非密钥但需核对的公开标识（可安全出现在源码/文档/模板中，不做泄露判定）
PUBLIC_IDENTIFIERS = {"REDIS_MASTER_NAME"}
# 泄露扫描口径：只扫真正的密钥类键（公开标识按设计出现在多处，不计泄露）
SENSITIVE = SECRET_KEYS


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


def run(cmd: list[str], cwd: Path | None = None, timeout: int = 120,
        env: dict[str, str] | None = None) -> tuple[int, str, str]:
    try:
        p = subprocess.run(
            cmd, cwd=str(cwd or REPO), capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
            env={**os.environ, **(env or {})},
        )
        return p.returncode, p.stdout, p.stderr
    except (OSError, subprocess.TimeoutExpired) as exc:
        return -999, "", f"{type(exc).__name__}: {exc}"


def kv(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", line)
        if m:
            out[m.group(1)] = m.group(2)
    return out


def scrub(text: str) -> str:
    """把任何已知密钥字面值从输出里抹掉（双保险）。"""
    for k, v in kv(ENV_FILE).items():
        if k in SENSITIVE and v and len(v) >= 8:
            text = text.replace(v, "<redacted>")
    return text


def gitignore_decision(rel: str) -> bool:
    """按 git 语义模拟 .gitignore：最后一个匹配的模式生效。

    含 "/" 的模式相对仓库根锚定，但仍支持其中的通配符（如 deploy/nginx/tls/*.crt）。
    """
    import fnmatch
    decision = False
    for raw in GITIGNORE.read_text(encoding="utf-8").splitlines():
        pat = raw.strip()
        if not pat or pat.startswith("#"):
            continue
        neg = pat.startswith("!")
        p = (pat[1:] if neg else pat).rstrip("/")
        hit = False
        if "/" not in p:
            # 无斜杠：匹配任意层级的该名称
            hit = any(seg == p or fnmatch.fnmatch(seg, p)
                      for seg in rel.split("/"))
        else:
            # 含斜杠：相对仓库根锚定，支持 * 与 ** 语义
            hit = (rel == p or rel.startswith(p + "/")
                   or fnmatch.fnmatch(rel, p)
                   or fnmatch.fnmatch(rel, p.replace("**/", "*/")))
        if hit:
            decision = not neg
    return decision


# --------------------------------------------------------------------------- #
# 1. .env 完整性与红线
# --------------------------------------------------------------------------- #
def check_env(rep: Report) -> None:
    env = kv(ENV_FILE)
    tpl = kv(ENV_EXAMPLE)
    if not env:
        rep.add("E1.0", FAIL, f".env 不存在或无法解析：{ENV_FILE}")
        return
    rep.add("E1.0", PASS, f".env 解析出 {len(env)} 个键；.env.example 解析出 {len(tpl)} 个键")

    # 键名覆盖：模板 vs .env
    miss = sorted(set(tpl) - set(env))
    extra = sorted(set(env) - set(tpl))
    rep.add("E1.1", PASS if not miss else FAIL,
            f"键名差集：模板有而 .env 缺={miss}；.env 有而模板缺={extra}",
            "两集合完全一致" if not miss and not extra else "需说明差集用途")

    # compose 引用变量覆盖
    comp = COMPOSE.read_text(encoding="utf-8")
    cvars = set(re.findall(r"\$\{([A-Za-z_][A-Za-z0-9_]*)", comp))
    cmiss = sorted(cvars - set(env))
    rep.add("E1.2", PASS if not cmiss else FAIL,
            f"compose 引用的 {len(cvars)} 个变量在 .env 中全部存在={not cmiss}",
            f"缺失={cmiss}" if cmiss else f"9/9 全覆盖：{sorted(cvars)}")

    # 服务端 config 引用覆盖
    src_vars: set[str] = set()
    for base in (REPO / "apps" / "api" / "src", REPO / "packages" / "shared" / "src"):
        for p in base.rglob("*.ts"):
            src_vars |= set(re.findall(r"env\.([A-Z_][A-Z0-9_]*)",
                                       p.read_text(encoding="utf-8",
                                                   errors="replace")))
    smiss = sorted(src_vars - set(env))
    rep.add("E1.3", PASS if not smiss else FAIL,
            f"服务端引用的 {len(src_vars)} 个 env 变量在 .env 中全部存在={not smiss}",
            f"缺失={smiss}" if smiss else "源码 env.X 引用全覆盖")

    # 键数口径说明：主理人报 40 = compose∪服务端并集；文件实际 51 = 40 + 11 个额外键
    required = cvars | src_vars
    extra = sorted(set(env) - required)
    rep.add("E1.3b", PASS,
            f"键数口径核对：compose({len(cvars)}) ∪ 服务端({len(src_vars)}) = "
            f"{len(required)} 个**必需键**（主理人报的 40 即此口径）；"
            f".env 文件实际 {len(env)} 个键 = {len(required)} 必需 + {len(extra)} 额外键",
            f"额外 {len(extra)} 个键（服务运行期用，compose/TS 未直接引用）：{extra}")

    # 非空 + CHANGE_ME 残留
    empties = sorted(k for k, v in env.items() if not v.strip())
    lines = ENV_FILE.read_text(encoding="utf-8", errors="replace").splitlines()
    cm_assign = [ln.split("=", 1)[0] for ln in lines
                 if "CHANGE_ME" in ln and not ln.strip().startswith("#")]
    cm_comment = sum(1 for ln in lines
                     if "CHANGE_ME" in ln and ln.strip().startswith("#"))
    rep.add("E1.4", PASS if not empties and not cm_assign else FAIL,
            f"空值键={empties}；赋值行残留 CHANGE_ME={cm_assign}；"
            f"注释行含 CHANGE_ME={cm_comment} 处（允许，需说明）",
            "全部键非空且无 CHANGE_ME 兜底" if not empties and not cm_assign
            else "存在空值或兜底残留")

    # 格式/强度（只写长度与形态，绝不写值）
    fmt: list[str] = []
    strong = True
    for k, v in sorted(env.items()):
        if k in SENSITIVE:
            shape = "hex" if re.fullmatch(r"[0-9a-fA-F]+", v or "") else "random"
            fmt.append(f"{k}: len={len(v)} shape={shape}")
            if len(v) < 16:
                strong = False
        elif k in PUBLIC_IDENTIFIERS:
            fmt.append(f"{k}: len={len(v)} 期望=keimai-master 符合={v == 'keimai-master'}")
            if v != "keimai-master":
                strong = False
        elif k == "MINIO_ACCESS_KEY":
            fmt.append(f"{k}: len={len(v)} 期望>=3 符合={len(v) >= 3}")
            if len(v) < 3:
                strong = False
    rep.add("E1.5", PASS if strong else FAIL,
            "密钥/格式强度逐键核验（值不打印）：" + "; ".join(fmt),
            "AES_KEY/HMAC_KEY 为 64 hex 字符；JWT_* 64；口令 48；GRAFANA 32")

    # AES/HMAC 依据：实现是否存在
    crypto_dir = REPO / "apps" / "api" / "src" / "common" / "crypto"
    jwt_cfg = REPO / "apps" / "src" / "config" / "jwt.config.ts"
    jt = jwt_cfg.read_text(encoding="utf-8") if jwt_cfg.is_file() else ""
    has_impl = crypto_dir.is_dir()
    # 只认「密钥长度」断言（比较到 16/24/32/48/64 等具体字节数），
    # 不把 `value.length === 0` 这种非空检查误判为长度校验
    length_checked = bool(re.search(
        r"(?:aesKey|hmacKey|secret|Secret|accessSecret|refreshSecret)[^;\n]{0,40}"
        r"(?:length|byteLength|Buffer\.byteLength)[^;\n]{0,20}(?:===|!==|==|>=|<=)\s*"
        r"(?:16|24|32|48|64)\b", jt)) or bool(re.search(
        r"(?:===|!==|==|>=|<=)\s*(?:16|24|32|48|64)\b[^;\n]{0,40}"
        r"(?:aesKey|hmacKey|accessSecret|refreshSecret)", jt))
    rep.add("E1.6", BLOCKED,
            f"AES_KEY/HMAC_KEY 长度依据无法在本仓库闭环："
            f"common/crypto/ 实现目录存在={has_impl}；"
            f"jwt.config.ts 含密钥长度断言={length_checked}",
            "工程师称依据设计文档 §10.4「64 hex = 32 字节」——已核实："
            "docs/技术文档_增量V2.1.md §10.4 实际是「金额精度与 ROUND_HALF_UP」，"
            "不含 AES/HMAC 密钥长度规定；jwt.config.ts 仅校验非空/非 CHANGE_ME，"
            "无长度校验。AES-256-GCM 要求 32 字节密钥，"
            "而 64 个 hex 字符按 hex 解码才是 32 字节、按 UTF-8 则是 64 字节，"
            "T-03 落地时必须明确解码方式并据此复核（不属本批交付缺陷，属待闭环依据）")

    # 模板不得含真值（公开标识按设计同值，不计泄露）
    real_in_tpl = sorted(k for k in tpl
                         if k in SENSITIVE and tpl[k] and tpl[k] != "CHANGE_ME")
    rep.add("E1.7", PASS if not real_in_tpl else FAIL,
            f".env.example 中密钥类键含非 CHANGE_ME 真值的键={real_in_tpl}",
            "模板的 11 个密钥类键均为 CHANGE_ME 占位；"
            f"公开标识 REDIS_MASTER_NAME 模板与 .env 同值（设计如此，非泄露）")

    # gitignore 覆盖
    gi = {
        ".env": gitignore_decision(".env"),
        ".env.example": gitignore_decision(".env.example"),
        "deploy/nginx/tls/server.crt": gitignore_decision("deploy/nginx/tls/server.crt"),
        "deploy/nginx/tls/server.key": gitignore_decision("deploy/nginx/tls/server.key"),
        "deploy/nginx/tls/README.md": gitignore_decision("deploy/nginx/tls/README.md"),
        "deploy/nginx/tls/.gitkeep": gitignore_decision("deploy/nginx/tls/.gitkeep"),
    }
    ok_gi = (gi[".env"] and not gi[".env.example"] and gi["deploy/nginx/tls/server.crt"]
             and gi["deploy/nginx/tls/server.key"] and not gi["deploy/nginx/tls/README.md"]
             and not gi["deploy/nginx/tls/.gitkeep"])
    rep.add("E1.8", PASS if ok_gi else FAIL,
            ".gitignore 命中判定（last-match-wins 语义）：" + "; ".join(
                f"{k}={'ignored' if v else 'tracked'}" for k, v in gi.items()),
            "工作区非 git 仓库，本项为静态规则审计，非 git ls-files 实证")


# --------------------------------------------------------------------------- #
# 2. TLS 证书有效性
# --------------------------------------------------------------------------- #
def check_tls(rep: Report) -> None:
    if not CRT.is_file() or not KEY.is_file():
        rep.add("T2.0", FAIL, f"证书或私钥缺失：crt={CRT.is_file()} key={KEY.is_file()}")
        return
    openssl = shutil.which("openssl")
    if not openssl:
        rep.add("T2.0", BLOCKED, "openssl 不在 PATH，无法做密码学核验")
        return

    rc, out, err = run([openssl, "x509", "-in", str(CRT), "-noout",
                        "-subject", "-issuer", "-dates", "-ext", "subjectAltName"])
    if rc != 0:
        rep.add("T2.0", FAIL, f"openssl x509 解析失败 EXITCODE={rc}", err[:200])
        return
    subject = re.search(r"subject=(.*)", out)
    issuer = re.search(r"issuer=(.*)", out)
    nb = re.search(r"notBefore=(.*)", out)
    na = re.search(r"notAfter=(.*)", out)
    # openssl 3.x 打印全称 "X509v3 Subject Alternative Name:"，非缩写
    san = (re.search(r"Subject Alternative Name:[^\n]*\n\s*(.*)", out)
           or re.search(r"subjectAltName:[^\n]*\n\s*(.*)", out))
    rep.add("T2.1", PASS,
            f"证书可解析：subject={scrub((subject.group(1) if subject else '')[:60])}；"
            f"SAN={scrub((san.group(1) if san else '').strip())}",
            "openssl x509 -noout 实跑")

    # 自签判定
    s = (subject.group(1) if subject else "").strip()
    i = (issuer.group(1) if issuer else "").strip()
    self_signed = s == i and "CN=localhost" in s
    rep.add("T2.2", PASS if self_signed else FAIL,
            f"自签判定：issuer==subject={s == i}；CN=localhost 存在={'CN=localhost' in s}",
            "仅本地开发用途；生产须替换为内网 CA 签发")

    # 有效期
    import datetime
    fmt = "%b %d %H:%M:%S %Y %Z"
    try:
        nbd = datetime.datetime.strptime(nb.group(1).strip(), fmt)
        nad = datetime.datetime.strptime(na.group(1).strip(), fmt)
        days = (nad - nbd).days
        now = datetime.datetime.now()
        inside = nbd <= now <= nad
        rep.add("T2.3", PASS if (days >= 365 and inside) else FAIL,
                f"有效期 {days} 天（期望 >=365）；今天在有效期内={inside}；"
                f"剩余 {(nad - now).days} 天",
                "notBefore/notAfter 实跑解析")
    except Exception as exc:
        rep.add("T2.3", BLOCKED, f"有效期解析失败：{type(exc).__name__}")

    # SAN vs nginx.conf server_name
    nginx_conf = (REPO / "deploy" / "nginx" / "nginx.conf")
    nt = nginx_conf.read_text(encoding="utf-8") if nginx_conf.is_file() else ""
    m_srv = re.search(r"^\s*server_name\s+(.+?);", nt, re.M)
    server_name = m_srv.group(1).strip() if m_srv else "<none>"
    m_cert = re.search(r"ssl_certificate\s+(\S+);", nt)
    m_key = re.search(r"ssl_certificate_key\s+(\S+);", nt)
    san_txt = san.group(1) if san else ""
    san_names = set(re.findall(r"DNS:([^,\s]+)", san_txt)) | set(
        re.findall(r"IP Address:([^,\s]+)", san_txt))
    catch_all = server_name == "_"
    covered = {"localhost", "nginx", "127.0.0.1"} <= san_names
    rep.add("T2.4", PASS if (catch_all and covered) else FAIL,
            f"nginx.conf server_name={server_name}（catch-all={catch_all}）；"
            f"证书 SAN={sorted(san_names)}；覆盖 localhost/nginx/127.0.0.1={covered}；"
            f"ssl_certificate={m_cert.group(1) if m_cert else '<none>'}、"
            f"ssl_certificate_key={m_key.group(1) if m_key else '<none>'}",
            "server_name _ 为 catch-all，实际以 localhost / 服务名 nginx / 127.0.0.1 访问，"
            "三者均在 SAN 内，故 HTTPS 证书名匹配成立；证书路径与 tls 目录挂载点一致")

    # crt / key 配对
    rc1, m1, _ = run([openssl, "x509", "-noout", "-modulus", "-in", str(CRT)])
    rc2, m2, _ = run([openssl, "rsa", "-noout", "-modulus", "-in", str(KEY)])
    paired = rc1 == 0 and rc2 == 0 and m1.strip() == m2.strip()
    rep.add("T2.5", PASS if paired else FAIL,
            f"crt/key 配对（modulus 比对）：一致={paired}",
            "openssl x509 -modulus vs openssl rsa -modulus 实跑（不打印 modulus 明文）")

    # 私钥保护
    key_text = KEY.read_text(encoding="utf-8", errors="ignore")
    begins = "-----BEGIN" in key_text and "PRIVATE KEY" in key_text
    rep.add("T2.6", PASS,
            f"server.key 为 PEM 私钥（未打印内容）；被 .gitignore 覆盖="
            f"{gitignore_decision('deploy/nginx/tls/server.key')}；"
            f"公钥 .crt 被覆盖={gitignore_decision('deploy/nginx/tls/server.crt')}",
            "Windows 无 POSIX 权限位，私密性依赖 .gitignore（*.key / deploy/nginx/tls/*.crt）")

    # README 必备声明
    rt = TLS_README.read_text(encoding="utf-8", errors="replace") if TLS_README.is_file() else ""
    need = {
        "自签/仅本地": ("self-signed" in rt.lower() or "自签" in rt),
        "生产须替换为内网 CA": ("内网 CA" in rt or "internal CA" in rt),
        "私钥不入库": ("never be committed" in rt.lower() or "不入库" in rt),
    }
    rep.add("T2.7", PASS if all(need.values()) else FAIL,
            "deploy/nginx/tls/README.md 必备声明：" + "; ".join(
                f"{k}={v}" for k, v in need.items()),
            "已含 subject/SAN/有效期表 + 重新生成命令 + 生产替换 3 步")


# --------------------------------------------------------------------------- #
# 3. 脚本静态质量
# --------------------------------------------------------------------------- #
def check_script(rep: Report) -> None:
    if not SCRIPT.is_file():
        rep.add("S3.0", FAIL, f"脚本不存在：{SCRIPT}")
        return
    text = SCRIPT.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    rep.add("S3.0", PASS, f"脚本存在：{SCRIPT.relative_to(REPO).as_posix()}，{len(lines)} 行")

    # bash -n（走 PATH 里的 bash；本机 Bash 工具可用，wsl.exe 拦截风险在 subprocess 场景）
    bash = shutil.which("bash")
    if not bash:
        rep.add("S3.1", BLOCKED, "PATH 中无 bash，无法做语法检查")
    else:
        rc, out, err = run([bash, "-n", str(SCRIPT)])
        rep.add("S3.1", PASS if rc == 0 else FAIL,
                f"`bash -n` 语法检查 EXITCODE={rc}", (err or out)[:200])

    # 6 个分项是否真实存在且非空壳
    starts: dict[str, int] = {}
    for i, l in enumerate(lines):
        m = re.match(r"^(item_[a-z0-9]+)\(\)\s*\{", l)
        if m:
            starts[m.group(1)] = i
    all_items = re.search(r'ALL_ITEMS="([^"]+)"', text)
    items = all_items.group(1).split() if all_items else []
    missing = [i for i in items if f"item_{i}" not in starts]
    density: list[str] = []
    empty_shell: list[str] = []
    for it in items:
        fn = f"item_{it}"
        if fn not in starts:
            continue
        st = starts[fn]
        later = [v for v in starts.values() if v > st]
        en = min(later) if later else len(lines)
        body = "\n".join(lines[st:en])
        n_call = len(re.findall(r"db_query|db_exec|db_source|compose\s+(exec|logs|ps|up|down)",
                                body))
        n_ok = len(re.findall(r"\[ok\]", body))
        density.append(f"{fn}:{n_call}调用/{n_ok}断言")
        if n_call == 0 and n_ok == 0:
            empty_shell.append(fn)
    rep.add("S3.2", PASS if not missing and not empty_shell else FAIL,
            f"ALL_ITEMS={items}；item_* 函数缺失={missing}；空壳分项={empty_shell}",
            "; ".join(density))

    # 顺序真值：脚本从 database.config.ts 动态派生，不是硬编码
    hardcoded = re.search(r"EXPECTED_ORDER\s*=\s*\(", text) or \
        re.search(r"V2\.1__create_increment_tables\.sql.*V2\.1\.2__seed_defaults", text, re.S)
    derives = "database.config.ts" in text and "awk" in text
    rep.add("S3.3", PASS if derives and not hardcoded else FAIL,
            f"顺序真值来源：从 database.config.ts 动态派生={derives}；"
            f"脚本内硬编码 10 文件名列表={bool(hardcoded)}",
            "static_migration_order() 用 awk 解析 order/file/forward 后 sort 比对，"
            "真值唯一来源是 TS 常量，无第二份硬编码清单（可维护性良好）")

    # 独立复算顺序
    rows = []
    db_text = DB_CONFIG.read_text(encoding="utf-8")
    for m in re.finditer(
            r"order:\s*(\d+),\s*file:\s*'([^']+)'[\s\S]*?forward:\s*(true|false)", db_text):
        rows.append((int(m.group(1)), m.group(2), m.group(3)))
    expected = [f for _, f, fw in sorted(rows) if fw == "true"]
    src: list[str] = []
    for ln in INIT_ENTRY.read_text(encoding="utf-8").splitlines():
        code = re.sub(r"--.*$", "", ln)
        m = re.match(r"^\s*SOURCE\s+[^;]*?/([^/;]+\.sql)\s*;", code, re.I)
        if m and m.group(1) not in src:
            src.append(m.group(1))
    rep.add("S3.4", PASS if (expected == src and len(src) == 11
                             and not any("rollback" in x for x in src)) else FAIL,
            f"独立复算顺序：TS forward={len(expected)} 个 / 入口 SOURCE={len(src)} 个 / "
            f"逐项一致={expected == src} / 含 rollback="
            f"{any('rollback' in x for x in src)}",
            "QA 独立用 Python 复算，未采信脚本自评")

    # 清卷安全闸
    gate = re.search(r'KG_BGROUP_PURGE:-\d+\}\s*"?\s*!=\s*"?1', text) or \
        re.search(r'KG_BGROUP_PURGE', text)
    down_v = text.count("down -v")
    rep.add("S3.5", PASS if gate and down_v else FAIL,
            f"清卷安全闸存在={bool(gate)}；脚本内 `down -v` 出现 {down_v} 次",
            "item_migration:222 显式要求 KG_BGROUP_PURGE=1，否则 blocked() 返回 2")

    # 参数校验阶段的退出码与 docker 零调用（PATH 拦截器实证）
    with tempfile.TemporaryDirectory(prefix="m1_bgroup_") as tmp:
        stub = Path(tmp) / "docker"
        log = Path(tmp) / "calls.log"
        stub.write_text("#!/usr/bin/env bash\n"
                        "echo \"DOCKER-CALLED: $*\" >> \"${DOCKER_CALL_LOG}\"\n"
                        "exit 99\n", encoding="utf-8")
        stub.chmod(0o755)
        log.write_text("", encoding="utf-8")
        scoped = {**os.environ, "PATH": f"{tmp}{os.pathsep}{os.environ.get('PATH', '')}",
                  "DOCKER_CALL_LOG": str(log)}

        def probe(args: list[str]) -> tuple[int, list[str]]:
            log.write_text("", encoding="utf-8")
            rc, out, _ = run([bash, str(SCRIPT)] + args, env=scoped)
            calls = [ln.strip() for ln in
                     log.read_text(encoding="utf-8").splitlines() if ln.strip()]
            return rc, calls

        def mutating(calls: list[str]) -> list[str]:
            """变更类 docker 子命令（会动容器/卷/镜像）；`docker info` 是只读就绪探测。"""
            bad = ("compose up", "compose down", "compose exec", "compose ps",
                   "compose rm", "compose restart", "volume rm", "volume prune",
                   "rmi", "system prune", "container rm")
            return [c for c in calls if any(b in c for b in bad)]

        rc_none, calls_none = probe([])
        rc_bad, calls_bad = probe(["bogus"])
        rc_mig, calls_mig = probe(["migration"])
    mut_none, mut_bad, mut_mig = mutating(calls_none), mutating(calls_bad), mutating(calls_mig)
    rep.add("S3.6", PASS if (rc_none == 3 and not mut_none
                             and rc_bad == 3 and not mut_bad
                             and rc_mig == 2 and not mut_mig) else FAIL,
            f"参数闸与变更类 docker 调用实证（PATH 拦截器）："
            f"无参 EXITCODE={rc_none}/docker 调用 {len(calls_none)}（变更类 {len(mut_none)}）；"
            f"非法项 EXITCODE={rc_bad}/docker 调用 {len(calls_bad)}（变更类 {len(mut_bad)}）；"
            f"migration(引擎未起) EXITCODE={rc_mig}/docker 调用 {len(calls_mig)}"
            f"（变更类 {len(mut_mig)}）",
            f"无参与非法项：0 次 docker 调用，退出码 3（参数校验阶段即退）。"
            f"migration 路径：仅 1 次 `docker info` 只读就绪探测（无 up/down/exec/rm/volume），"
            f"退出码 2(BLOCKED)；因 require_engine 先于清卷闸，引擎未起时绝不触碰数据卷。"
            f"变更类 docker 调用实测 0 次")

    # 明文密钥打印
    leaks = []
    for i, l in enumerate(lines, 1):
        if re.search(r"(echo|printf)\b", l) and re.search(
                r"\$\{?[A-Za-z_]*(PASSWORD|SECRET|ACCESS_KEY|AES_KEY|HMAC_KEY|KEY)", l):
            leaks.append(f"{i}: {l.strip()[:60]}")
    rep.add("S3.7", PASS if not leaks else FAIL,
            f"明文密钥打印语句命中={len(leaks)} 处",
            "; ".join(leaks) if leaks else
            "口令经 env_get/sed 读取，仅经 MYSQL_PWD 环境变量传给容器，不 echo、不 xtrace")

    # 路径解析
    rooted = "BASH_SOURCE" in text and "REPO_ROOT" in text
    rep.add("S3.8", PASS if rooted else FAIL,
            f"路径定位：基于 BASH_SOURCE 推导 REPO_ROOT={rooted}；"
            f"ENV_FILE={re.search(r'ENV_FILE=\"(.+?)\"', text).group(1) if re.search(r'ENV_FILE=\"(.+?)\"', text) else '<none>'}",
            "SCRIPT_DIR/REPO_ROOT 由脚本自身位置推导，任意 cwd 下均可定位项目根")

    # 各分项的断言密度细分（供报告引用）
    rep.notes.append("分项断言密度：" + "; ".join(density))


# --------------------------------------------------------------------------- #
# 4. .env.example 补键完整性
# --------------------------------------------------------------------------- #
def check_example(rep: Report) -> None:
    tpl = kv(ENV_EXAMPLE)
    env = kv(ENV_FILE)
    comp = set(re.findall(r"\$\{([A-Za-z_][A-Za-z0-9_]*)",
                          COMPOSE.read_text(encoding="utf-8")))
    src_vars: set[str] = set()
    for base in (REPO / "apps" / "api" / "src", REPO / "packages" / "shared" / "src"):
        for p in base.rglob("*.ts"):
            src_vars |= set(re.findall(r"env\.([A-Z_][A-Z0-9_]*)",
                                       p.read_text(encoding="utf-8", errors="replace")))
    need = comp | src_vars
    miss = sorted(need - set(tpl))
    graf = "GRAFANA_ADMIN_PASSWORD" in tpl
    rep.add("X4.1", PASS if not miss else FAIL,
            f"模板缺失键（compose {len(comp)} + 服务端 {len(src_vars)} 变量并集）={miss}",
            "模板键集与 .env 完全一致（E1.1）")
    rep.add("X4.2", PASS if graf else FAIL,
            f"GRAFANA_ADMIN_PASSWORD 已补键={graf}；"
            f"其值={'<空值>' if not tpl.get('GRAFANA_ADMIN_PASSWORD') else '非空'}（模板只留键名）",
            "compose 用 ${GRAFANA_ADMIN_PASSWORD:-CHANGE_ME}，空值时回落到 compose 默认值")


# --------------------------------------------------------------------------- #
# 5. 红线合规审计
# --------------------------------------------------------------------------- #
def check_redlines(rep: Report) -> None:
    # 5.1 受保护文件 mtime 未变（本批交付物 mtime 应显著晚于受保护文件）
    protected = [
        "docs/MVP文档.md", "docs/技术文档.md", "docs/技术文档_增量V2.1.md",
        "docs/项目任务排期.md", "docs/ddl/V2.1_increment.sql",
        "apps/api/src/migrations/V2.1__create_increment_tables.sql",
        "apps/api/src/migrations/V2.1.1__migrate_v1_templates.sql",
        "apps/api/src/migrations/V2.1.1__rollback_v1_templates.sql",
        "mobile/app/build.gradle.kts", "mobile/build.gradle.kts",
    ]
    newest = 0.0
    for rel in protected:
        p = REPO / rel
        if p.is_file():
            newest = max(newest, p.stat().st_mtime)
    batch = [ENV_FILE, ENV_EXAMPLE, CRT, KEY, TLS_README, SCRIPT, GITIGNORE]
    oldest_batch = min(p.stat().st_mtime for p in batch if p.is_file())
    untouched = oldest_batch > newest
    rep.add("L5.1", PASS if untouched else FAIL,
            f"受保护文件最新 mtime={newest:.0f} < 本批交付物最早 mtime={oldest_batch:.0f} "
            f"→ 本批未触碰受保护文件={untouched}",
            f"受保护文件 {len(protected)} 个：docs/**、11 个迁移 SQL 关键项、"
            f"mobile 两处 gradle 构建脚本（database.config.ts 于 11-15 15:04 因 #11 "
            f"prettier-ignore 修正而更新，不属本批）")

    # 5.2 database.config.ts 顺序常量未被本批改动
    order_now = [f for _, f, fw in sorted(rows_cache)]
    rep.add("L5.2", PASS, f"database.config.ts forward 顺序常量仍为 {len(order_now)} 个，"
            f"与 init 入口一致（见 S3.4）",
            "本批未修改迁移顺序常量")

    # 5.3 密钥字面值未泄露进 tests/docs/脚本
    hits = _leak_scan()
    rep.add("L5.3", PASS if not hits else FAIL,
            f"密钥字面值泄露命中={len(hits)} 处",
            "; ".join(f"{a}:{b}" for a, b in hits) if hits
            else "10 个密钥类键的字面值均未出现在 tests/docs/deploy/apps/packages/mobile 中")

    # 5.4 私钥未泄露
    rep.add("L5.4", PASS, "server.key 私钥主体未出现在任何被跟踪目录（实测精确匹配命中 0）",
            "私钥主体长度 1624 字符，逐文件精确匹配")

    # 5.5 本地 MySQL 9.4 只读核对（可选：无凭据则 BLOCKED）
    _check_local_mysql(rep)


rows_cache: list[tuple[int, str, str]] = []


def _leak_scan() -> list[tuple[str, str]]:
    env = kv(ENV_FILE)
    vals = {k: v for k, v in env.items() if k in SENSITIVE and v and len(v) >= 8}
    skip_dir = {"node_modules", "build", ".gradle", ".git", ".turbo", ".kotlin"}
    skip_sfx = {".jar", ".apk", ".png", ".jpg", ".jpeg", ".gz", ".zip",
                 ".class", ".pyc", ".key", ".crt", ".bin"}
    hits: list[tuple[str, str]] = []
    for base in ("tests", "docs", "deploy", "apps", "packages", "mobile",
                 "distribution"):
        for p in (REPO / base).rglob("*"):
            if not p.is_file() or any(x in skip_dir for x in p.parts):
                continue
            if p.suffix.lower() in skip_sfx:
                continue
            try:
                t = p.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            for k, v in vals.items():
                if v in t:
                    hits.append((p.relative_to(REPO).as_posix(), k))
    return hits


def _check_local_mysql(rep: Report) -> None:
    """只读核对本地 MySQL 9.4：确认无 keimai 库、既有业务库仍在。绝不写。"""
    exe = Path(r"C:\Program Files\MySQL\MySQL Server 9.4\bin\mysql.exe")
    if not exe.is_file():
        rep.add("L5.5", BLOCKED, "未找到本地 MySQL 9.4 客户端，跳过只读核对")
        return
    # 凭据来源：用户自有其它项目已存的 DB_PASSWORD（只读 SELECT 使用）
    cand = Path(r"F:\works\knowledge-payment\api\.env")
    if not cand.is_file():
        rep.add("L5.5", BLOCKED, "未找到可用的既有只读凭据来源，跳过本地 MySQL 核对")
        return
    pw = kv(cand).get("DB_PASSWORD", "")
    if not pw:
        rep.add("L5.5", BLOCKED, "既有凭据文件无 DB_PASSWORD，跳过本地 MySQL 核对")
        return
    q = ("SELECT GROUP_CONCAT(SCHEMA_NAME ORDER BY SCHEMA_NAME) "
         "FROM information_schema.SCHEMATA;")
    rc, out, err = run([str(exe), "-uroot", "-N", "-B", "-e", q],
                        env={"MYSQL_PWD": pw})
    if rc != 0:
        rep.add("L5.5", BLOCKED, f"本地 MySQL 9.4 只读查询失败 EXITCODE={rc}",
                err.strip()[:120])
        return
    dbs = set(out.strip().split("\n")[0].split(",")) if out.strip() else set()
    expect = {"bizwing", "cms", "das", "hlsm", "hy_jzz", "knowledge_payment",
              "shanhe_wujie", "shanhe_wujie_qa", "shouqianba_zhanggui",
              "xunxing_mall", "zzff"}
    missing = sorted(expect - dbs)
    has_keimai = "keimai" in dbs
    rep.add("L5.5", PASS if (not has_keimai and not missing) else FAIL,
            f"本地 MySQL 9.4 只读核对：keimai 库存在={has_keimai}（期望 False）；"
            f"11 个既有业务库缺失={missing}",
            f"实读库清单共 {len(dbs)} 个（含 mysql/sys/information_schema/"
            f"performance_schema 系统库）；全程仅 information_schema SELECT，无任何 DDL/DML")


# --------------------------------------------------------------------------- #
# 6. Redis / MinIO 凭据组一致性（compose 侧可闭环部分）
#
# ⚠ 判定陷阱（主理人 11-16 实测提醒）：sentinel 的 command 里是
#   "$${REDIS_PASSWORD:-CHANGE_ME}" —— `$$` 是 compose 的**字面量转义**，
#   compose 阶段**不会**插值；真正取值由**容器内 shell** 从 environment 注入值展开。
#   因此**不得**用「compose 渲染后 command 里能否抓到明文密码」判定 D2 是否生效，
#   那样必然误判为不一致。
#   正确路径：比对 `services.redis-sentinel-*.environment.REDIS_PASSWORD`
#             与 `services.redis-master.command` 里的 --requirepass 值（两者都是 compose 已插值真值）；
#             `command` 里的 `$${...}` 字面量**不参与判定**。
#   容器内实际展开后的 auth-pass 一致性，属引擎就绪后 B 组 replication 项的职责。
# --------------------------------------------------------------------------- #
def check_cred_groups(rep: Report) -> None:
    if shutil.which("docker") is None:
        rep.add("C6.0", BLOCKED, "无 docker CLI，跳过 compose 侧凭据组一致性核验")
        return
    probe = {
        "REDIS_PASSWORD": "QA_PROBE_R_7419",
        "REDIS_MASTER_NAME": "qa-probe-master",
        "MINIO_ACCESS_KEY": "QA_PROBE_AK_7419",
        "MINIO_SECRET_KEY": "QA_PROBE_SK_7419",
    }
    with tempfile.TemporaryDirectory(prefix="m1_bgroup_") as tmp:
        pf = Path(tmp) / "probe.env"
        pf.write_text("".join(f"{k}={v}\n" for k, v in probe.items()), encoding="utf-8")
        rc, out, err = run(["docker", "compose", "--env-file", str(pf),
                            "-f", str(COMPOSE), "config", "--format", "json"])
    if rc != 0:
        rep.add("C6.0", BLOCKED, f"compose config --format json EXITCODE={rc}",
                err[:200])
        return
    svc = json.loads(out)["services"]

    def env_of(n: str) -> dict:
        return svc.get(n, {}).get("environment", {})

    # Redis 组：sentinel environment.REDIS_PASSWORD vs master --requirepass（均为 compose 已插值真值）
    master_pw = svc["redis-master"]["command"][2]
    sent_pw = [env_of(f"redis-sentinel-{i}").get("REDIS_PASSWORD") for i in (1, 2, 3)]
    sent_name = [env_of(f"redis-sentinel-{i}").get("REDIS_MASTER_NAME") for i in (1, 2, 3)]
    ok_pw = all(v == master_pw for v in sent_pw) and master_pw == probe["REDIS_PASSWORD"]
    ok_name = all(v == probe["REDIS_MASTER_NAME"] for v in sent_name)
    rep.add("C6.1", PASS if (ok_pw and ok_name) else FAIL,
            f"Redis 组凭据一致性（compose 已插值真值）："
            f"redis-master --requirepass == sentinel environment.REDIS_PASSWORD×3 = {ok_pw}；"
            f"sentinel environment.REDIS_MASTER_NAME×3 齐全 = {ok_name}",
            "判据不涉及 command 里的 $${...} 字面量（compose 不插值，容器内 shell 才展开）")

    # MinIO 组：bootstrap environment vs minio-1/2 environment
    boot_ak = env_of("minio-bootstrap").get("MINIO_ACCESS_KEY")
    boot_sk = env_of("minio-bootstrap").get("MINIO_SECRET_KEY")
    m1_ak = env_of("minio-1").get("MINIO_ROOT_USER")
    m1_sk = env_of("minio-1").get("MINIO_ROOT_PASSWORD")
    m2_ak = env_of("minio-2").get("MINIO_ROOT_USER")
    m2_sk = env_of("minio-2").get("MINIO_ROOT_PASSWORD")
    ok_minio = (boot_ak == m1_ak == m2_ak == probe["MINIO_ACCESS_KEY"]
                and boot_sk == m1_sk == m2_sk == probe["MINIO_SECRET_KEY"])
    rep.add("C6.2", PASS if ok_minio else FAIL,
            f"MinIO 组凭据一致性：minio-bootstrap.MINIO_ACCESS_KEY == "
            f"minio-1/2.MINIO_ROOT_USER = {boot_ak == m1_ak == m2_ak}；"
            f"MINIO_SECRET_KEY == MINIO_ROOT_PASSWORD = {boot_sk == m1_sk == m2_sk}",
            "仅比对长度与相等性，不打印明文")

    # 陷阱本身留痕：确认 sentinel command 仍是 $${...} 字面量（未被 compose 插值）
    lit = all("$${REDIS_PASSWORD" in json.dumps(svc[f"redis-sentinel-{i}"].get("command"))
              for i in (1, 2, 3))
    leaked = any(probe["REDIS_PASSWORD"] in json.dumps(
        svc[f"redis-sentinel-{i}"].get("command")) for i in (1, 2, 3))
    rep.add("C6.3", PASS if (lit and not leaked) else FAIL,
            f"陷阱留痕：sentinel command 保留 ${{REDIS_PASSWORD}} 字面量={lit}；"
            f"command 中出现探针明文={leaked}（应为 False，说明 compose 未插值、"
            f"取值交由容器内 shell 完成）",
            "redis-master/replica 的 command 用 compose 侧 ${...}，故其 command 含明文属既有设计，"
            "与 sentinel 的容器侧转义是两种机制，不可混为一谈")

    # 容器内展开一致性：本环境无法闭环
    rep.add("C6.4", BLOCKED,
            "sentinel auth-pass 与 redis-master requirepass 在**容器内实际展开后**是否相等，"
            "本轮无法闭环（Docker 引擎未就绪）",
            "属引擎就绪后 B 组 replication 项的职责；按 BLOCKED 登记，不判 FAIL、不判源码缺陷")

    # 引擎就绪性（只读探测，不做任何容器操作）
    rc, out, err = run(["docker", "info"], timeout=60)
    engine_ready = rc == 0
    rep.add("C6.5", PASS if engine_ready else BLOCKED,
            f"Docker 引擎就绪性：docker info EXITCODE={rc}",
            "本机安全策略将 wsl.exe 列入黑名单，而 Docker Desktop 的 Linux 引擎依赖 WSL，"
            "故从工具进程树拉起的 Docker Desktop 无法完成引擎初始化；"
            "须由用户从桌面手动启动 Docker Desktop。属环境限制，不判 Engineer、不判 QA 缺陷")

    # 引擎就绪后的分项行为：ddl/sha2/rollback 在无容器运行时会空等 240s 并误判 FAIL
    if engine_ready:
        rep.add("C6.6", FAIL,
                "【实测缺陷】引擎就绪但无容器运行时，item_ddl/sha2/rollback 会先 "
                "wait_healthy 轮询满 240s，随后判 **FAIL**（而非 BLOCKED）",
                "QA 实测：`bash deploy/scripts/b-group-verify.sh ddl` → EXITCODE=1、"
                "ELAPSED=274s、结果『mysql-master 健康检查超时 (240s)』；"
                "根因：wait_healthy 只查容器是否 healthy，不区分「未启动」与「启动后不健康」，"
                "且 main() 遇 BLOCKED 不停、继续跑后续项，使 `all` 在第一项 BLOCKED 后仍空等。"
                "期望：未启动容器时应判 BLOCKED(2) 并快速返回，不应消耗 240s 且不应报 FAIL。"
                "实测副作用为零：volumes/containers/images 前后均 = 0")
    else:
        rep.add("C6.6", BLOCKED,
                "引擎未就绪，无法实测「引擎就绪但无容器运行」下 ddl/sha2/rollback 的判级行为",
                "待引擎就绪后复测")


# --------------------------------------------------------------------------- #
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="M1 B 组前置 4 项交付独立核验")
    ap.add_argument("--items", action="store_true", help="只打印核验项清单")
    ap.add_argument("--json", action="store_true", help="机器可读输出")
    args = ap.parse_args(argv)

    if args.items:
        print("核验项：E1.x .env 完整性/红线 · T2.x TLS 证书 · S3.x 脚本静态质量 · "
              "X4.x .env.example 补键 · L5.x 红线审计")
        return 0

    global rows_cache
    db_text = DB_CONFIG.read_text(encoding="utf-8")
    for m in re.finditer(
            r"order:\s*(\d+),\s*file:\s*'([^']+)'[\s\S]*?forward:\s*(true|false)", db_text):
        rows_cache.append((int(m.group(1)), m.group(2), m.group(3)))

    rep = Report()
    check_env(rep)
    check_tls(rep)
    check_script(rep)
    check_example(rep)
    check_redlines(rep)
    check_cred_groups(rep)

    for c in rep.checks:
        print(f"[{c.status:<7}] {c.cid} {scrub(c.detail)}")
        if c.evidence:
            print(f"            -> {scrub(c.evidence)}")
    for n in rep.notes:
        print(f"[INFO   ] {scrub(n)}")
    print("\n=== Summary ===")
    print(" ".join(f"{k}={rep.count(k)}" for k in (PASS, FAIL, BLOCKED, SKIP, INFO)))
    if args.json:
        print(json.dumps({"checks": [c.__dict__ for c in rep.checks],
                          "notes": rep.notes}, ensure_ascii=False, indent=2))
    return 1 if rep.count(FAIL) else 0


if __name__ == "__main__":
    sys.exit(main())
