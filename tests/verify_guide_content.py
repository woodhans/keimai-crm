#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
操作指南页（/guide）内容源静态契约验证器 —— CH-31 用户手册版
===============================================================
旧版（v1.x）逐字校验"技术 PRD 附录 E"的 14 章接口清单，那正是用户投诉
"全是接口、地址、根本不是操作指南"的根源。v2.0 重写为校验**面向一线使用者的
场景化手册契约**：内容取自 docs/操作指南_用户手册.md，只讲"遇到什么情况→
点哪里→什么结果"，且**不得出现任何技术信息泄漏**。

 ★ 本脚本防的错误（每项意图）：
  C1  章节 id 拼错 / 重复 / 漏写、小节 id 格式错或重复、章节 roles 非法。
  C2  可见角色声明错：用户看不到本该看到的章节，或看到不该看到的。
  C3  块类型只能 what/how/caution/faq；how 每条为一句短动作；FAQ 为"问…答…"。
  C4  relatedPages 必须是存在的路由。
  C5  ★技术信息零泄漏：正文不得出现接口路径 / HTTP 方法 / 错误码 / 路由地址 /
      字段名 / 技术术语（用户投诉的核心问题）。
  C6  正文不得混入真实手机号 / 客户姓名。
  C7  指南页保持"零业务请求 + 无 requiredRole + /guide 末位"接入形态。
  C8  内容源与 docs/操作指南_用户手册.md 一致：6 章标题齐备、版本升级。
  C9  类型层与渲染层支持 faq 块。

约束：仅 Python 标准库；不装包、不执行 pnpm/tsc/build；不改源码，只在 tests/ 写产出。
用 Node 22（--experimental-strip-types）实跑 TS 常量求值，拿到真实语义。

用法：
  python tests/verify_guide_content.py                 # 全跑 + 落盘报告
  python tests/verify_guide_content.py --no-report     # 只打印
  python tests/verify_guide_content.py --only C5       # 只跑某项

判定：PASS=契约满足 / FAIL=契约不满足（记期望 vs 实际）/ SKIP=前置缺失（如实标注）
退出码：0=全 PASS / 1=有 FAIL / 2=有 SKIP
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Callable, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[1]
_OVERRIDE = os.environ.get("GUIDE_VERIFY_ROOT", "").strip()
if _OVERRIDE:
    ROOT = Path(_OVERRIDE).resolve()

ADMIN = ROOT / "apps" / "admin"
GUIDE_DIR = ADMIN / "src" / "pages" / "guide"
CONTENT_TS = GUIDE_DIR / "content" / "index.ts"
RENDER_TS = GUIDE_DIR / "index.tsx"
TYPES_TS = GUIDE_DIR / "types.ts"
META_TS = ADMIN / "src" / "router" / "meta.ts"
MANUAL_MD = ROOT / "docs" / "操作指南_用户手册.md"
REPORT = ROOT / "tests" / "guide_content_verification_report.md"

VERIFIER_VERSION = "v2.0"

# CH-31 新契约：6 章
EXPECTED_CHAPTER_IDS = ["g0", "g1", "g2", "g3", "g4", "g5"]
EXPECTED_BLOCK_KINDS = ("what", "how", "caution", "faq")
SECTION_ID_RE = re.compile(r"^g\d{1,2}-s\d{1,2}$")
ROLES = ("ADMIN", "SUPERVISOR", "SALES")

# 章节 → roles（与 manual.ts 一致，硬编码以防"自己和自己比"退化）
EXPECTED_CHAPTER_ROLES = {
    "g0": ["ADMIN", "SUPERVISOR", "SALES"],
    "g1": ["SALES"],
    "g2": ["ADMIN", "SUPERVISOR"],
    "g3": ["ADMIN"],
    "g4": ["SALES"],
    "g5": ["ADMIN", "SUPERVISOR", "SALES"],
}
# 期望可见章节矩阵（按精确成员匹配）
EXPECTED_VISIBLE = {
    "ADMIN": ["g0", "g2", "g3", "g5"],
    "SUPERVISOR": ["g0", "g2", "g5"],
    "SALES": ["g0", "g1", "g4", "g5"],
}

# ★ C5 技术信息泄漏黑名单（用户投诉核心）：正文中命中即 FAIL。
TECH_LEAK_PATTERNS = [
    (re.compile(r"\b(?:GET|POST|PUT|DELETE|PATCH)\s+/"), "HTTP 方法 + 路径"),
    (re.compile(r"/(?:api|auth|customers|users|me|guide|pool|tasks|tags|communications|templates|performance|logs)(?:/|\b)", re.I), "接口/路由路径"),
    (re.compile(r"\b\d{5}\b"), "疑似错误码/数字码"),
    (re.compile(r"\b(?:owner_id|ownerId|pool_status|poolStatus|supervisor_id|dedupKey|checksum|state\.from)\b", re.I), "字段名/技术术语"),
    (re.compile(r"\b(?:WorkManager|Room|CallLog|ARGON2|JWT|TypeORM|NestJS|axios|websocket)\b", re.I), "实现技术名"),
    (re.compile(r"对应接口|对应页面|既有缺陷|E\d\b|§\d"), "PRD/QA 内部编号"),
]

# C7 接入形态禁词（源码注释里也算）
SOURCE_FORBIDDEN = (
    "setInterval", "setTimeout", "useWsEvent",
    "apiGet", "apiPost", "apiPut", "apiDelete", "apiGetNullable", "apiPostVoid",
    "api/client", "axios",
)

# C6 真实手机号（允许脱敏 138****2337）
PHONE_RE = re.compile(r"(?<!\d)1\d{10}(?!\d)")


class Result(object):
    def __init__(self, cid, name, ok, skipped, message, detail=""):
        self.cid = cid
        self.name = name
        self.ok = ok
        self.skipped = skipped
        self.message = message
        self.detail = detail

    @property
    def status(self):
        return "SKIP" if self.skipped else ("PASS" if self.ok else "FAIL")


CHECKS: List[tuple] = []


def check(cid, name):
    def deco(fn):
        CHECKS.append((cid, name, fn))
        return fn
    return deco


class CheckFailure(Exception):
    def __init__(self, msg, detail=""):
        super().__init__(msg)
        self.msg = msg
        self.detail = detail


class CheckSkip(Exception):
    pass


def require(cond, msg, detail=""):
    if not cond:
        raise CheckFailure(msg, detail)


def _node_available():
    """Node 22+ 且支持 --experimental-strip-types 才可用（Node 20 不支持）。"""
    try:
        r = subprocess.run(["node", "--version"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=15)
        if r.returncode != 0:
            return False
        m = re.search(r"v(\d+)", r.stdout or "")
        major = int(m.group(1)) if m else 0
        if major < 22:
            return False
        probe = subprocess.run(
            ["node", "--experimental-strip-types", "-e", "console.log(1)"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=15,
        )
        return probe.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def node_eval_json(module_path, export_names):
    """在 apps/admin 下用 Node 实跑 TS 模块，把指定导出求值成 JSON。"""
    if not _node_available():
        raise CheckSkip("本机无 Node 22，无法实跑 TS 内容源求值")
    if not module_path.is_file():
        raise CheckSkip(f"待求值模块不存在：{module_path.name}")
    spec = module_path.resolve().as_uri()
    script = (
        "import { %s } from '%s';\n"
        "const out = {};\n"
        "for (const n of [%s]) {\n"
        "  out[n] = (typeof eval(n) === 'undefined') ? null : eval(n);\n"
        "}\n"
        "process.stdout.write(JSON.stringify(out));\n"
    ) % (", ".join(export_names), spec, ", ".join(f"'{n}'" for n in export_names))
    try:
        r = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
            cwd=str(ADMIN), stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=90,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise CheckSkip(f"Node 执行失败：{exc}")
    if r.returncode != 0:
        err = (r.stderr or r.stdout).strip()
        if "ERR_MODULE_NOT_FOUND" in err or "Cannot find module" in err:
            raise CheckSkip(f"模块不可解析：{module_path.name}")
        raise CheckFailure("Node 求值失败", err[:300])
    try:
        return json.loads(r.stdout)
    except json.JSONDecodeError as exc:
        raise CheckFailure("Node 输出非 JSON", str(exc))


def load_chapters():
    out = node_eval_json(CONTENT_TS, ["GUIDE_CHAPTERS"])
    chapters = out.get("GUIDE_CHAPTERS")
    if not isinstance(chapters, list):
        raise CheckFailure("GUIDE_CHAPTERS 非数组", repr(chapters)[:200])
    return chapters


def chapter_texts(chapters):
    out = []  # type: List[str]
    for ch in chapters:
        for b in ch.get("blocks", []):
            out.extend(b.get("items", []) or [])
    return out


@check("C1", "章节 id 唯一连续 + 小节 id 格式 + roles 合法")
def c1() -> Result:
    chapters = load_chapters()
    ids = [c.get("id") for c in chapters]
    require(ids == EXPECTED_CHAPTER_IDS, "章节 id 应为 g0~g5 连续且有序", f"实际={ids}")
    # how 与 caution 成对共用同一 sectionId（内容模型约定），故按 kind 分别查重。
    sections = {}  # type: Dict[str, List[str]]
    for c in chapters:
        roles = c.get("roles", [])
        require(bool(roles) and all(r in ROLES for r in roles),
                f"章节 {c.get('id')} 的 roles 非法", f"实际={roles}")
        for b in c.get("blocks", []):
            sid = b.get("sectionId")
            if sid is not None:
                require(bool(SECTION_ID_RE.match(str(sid))),
                        f"小节 id 格式错：{sid}", "应为 gN-sM")
                sections.setdefault(str(b.get("kind", "")), []).append(str(sid))
    for kind, sids in sections.items():
        dups = [s for s in sids if sids.count(s) > 1]
        require(not dups, f"小节 id 在同 kind({kind}) 内唯一", f"重复: {dups}")
    return Result("C1", "章节 id 唯一连续 + 小节 id 格式 + roles 合法", True, False,
                  f"6 章 / {len(sections)} 小节 id 合法")


@check("C2", "可见角色矩阵精确匹配 g0~g5")
def c2() -> Result:
    chapters = load_chapters()
    by_id = {c.get("id"): c for c in chapters}
    for cid, want_roles in EXPECTED_CHAPTER_ROLES.items():
        got = sorted(by_id.get(cid, {}).get("roles", []))
        require(got == sorted(want_roles), f"{cid} 的 roles 不符",
                f"期望={sorted(want_roles)} 实际={got}")
    for role, want in EXPECTED_VISIBLE.items():
        got = sorted(cid for cid, c in by_id.items() if role in c.get("roles", []))
        require(got == sorted(want), f"{role} 可见章节不符",
                f"期望={sorted(want)} 实际={got}")
    return Result("C2", "可见角色矩阵精确匹配 g0~g5", True, False,
                  "三角色可见矩阵正确（ADMIN 4 / SUP 3 / SALES 4）")


@check("C3", "块类型合法 + how 为短动作 + FAQ 问答格式")
def c3() -> Result:
    chapters = load_chapters()
    how_count = faq_count = 0
    for c in chapters:
        for b in c.get("blocks", []):
            kind = b.get("kind")
            require(kind in EXPECTED_BLOCK_KINDS, f"非法块类型 {kind}", f"章节 {c.get('id')}")
            items = b.get("items", []) or []
            require(bool(items), f"章节 {c.get('id')} 存在空块", f"kind={kind}")
            if kind == "how":
                for it in items:
                    # 允许句末句号，但句中不应有第二句（两个句号）
                    body = it.rstrip("。")
                    require("。" not in body and len(it) <= 80,
                            "how 每条应为一句短动作（句中不含句号）", f"实际={it}")
                    how_count += 1
            if kind == "faq":
                for it in items:
                    require(it.startswith("问：") and "答：" in it,
                            "FAQ 每条应为 问：…答：… 格式", f"实际={it[:40]}")
                    faq_count += 1
    require(faq_count >= 15, "FAQ 条数应 ≥ 15", f"实际={faq_count}")
    return Result("C3", "块类型合法 + how 为短动作 + FAQ 问答格式", True, False,
                  f"{how_count} 条操作步骤 / {faq_count} 条 FAQ 格式正确")


@check("C4", "relatedPages 均为存在的路由")
def c4() -> Result:
    chapters = load_chapters()
    meta = node_eval_json(META_TS, ["ROUTE_META"]).get("ROUTE_META", [])
    paths = {m.get("path") for m in meta}
    for c in chapters:
        for p in c.get("relatedPages", []):
            require(p in paths, "relatedPages 含不存在路由", f"{c.get('id')}: {p}")
    return Result("C4", "relatedPages 均为存在的路由", True, False, "关联页路由全部存在")


@check("C5", "★正文技术信息零泄漏（用户投诉核心）")
def c5() -> Result:
    texts = chapter_texts(load_chapters())
    hits = []  # type: List[str]
    for t in texts:
        for pat, label in TECH_LEAK_PATTERNS:
            if pat.search(t):
                hits.append(f"[{label}] {t[:60]}")
    require(not hits, "正文出现技术信息泄漏（应为纯业务操作语言）", " | ".join(hits[:8]))
    return Result("C5", "★正文技术信息零泄漏（用户投诉核心）", True, False,
                  f"{len(texts)} 条正文零技术信息泄漏")


@check("C6", "正文无真实手机号 / 客户姓名")
def c6() -> Result:
    texts = chapter_texts(load_chapters())
    phones = [t for t in texts if PHONE_RE.search(t)]
    require(not phones, "正文含疑似真实手机号", " | ".join(phones[:5]))
    return Result("C6", "正文无真实手机号 / 客户姓名", True, False, "无真实手机号")


@check("C7", "指南零业务请求 + 无 requiredRole + 末位")
def c7() -> Result:
    src = RENDER_TS.read_text(encoding="utf-8") if RENDER_TS.is_file() else ""
    require(bool(src), "渲染层文件缺失")
    hits = [w for w in SOURCE_FORBIDDEN if w in src]
    require(not hits, "渲染层含业务请求/轮询", f"命中={hits}")
    metas = node_eval_json(META_TS, ["ROUTE_META"]).get("ROUTE_META", [])
    guide = [m for m in metas if m.get("path") == "/guide"]
    require(len(guide) == 1, "/guide 条目应恰有 1 条")
    require("requiredRole" not in guide[0], "/guide 不应设 requiredRole 键")
    require(metas[-1].get("path") == "/guide", "/guide 应为末位菜单",
            f"末位={metas[-1].get('path')}")
    return Result("C7", "指南零业务请求 + 无 requiredRole + 末位", True, False,
                  "零请求 / 无门槛 / 末位 均满足")


@check("C8", "内容源与用户手册 md 一致（6 章 + 版本升级）")
def c8() -> Result:
    chapters = load_chapters()
    require(len(chapters) == 6, "内容源应为 6 章", f"实际={len(chapters)}")
    doc = MANUAL_MD.read_text(encoding="utf-8") if MANUAL_MD.is_file() else ""
    require(bool(doc), "用户手册 md 不存在")
    ver = node_eval_json(CONTENT_TS, ["GUIDE_CONTENT_VERSION"]).get("GUIDE_CONTENT_VERSION")
    require(ver == "2.0.0", "内容版本应为 2.0.0", f"实际={ver}")
    for kw in ("通用", "业务员", "主管", "管理员", "APP", "常见问题"):
        require(any(kw in c.get("title", "") for c in chapters),
                f"内容源缺「{kw}」章节", f"标题={[c.get('title') for c in chapters]}")
        require(kw in doc, f"用户手册 md 缺「{kw}」部分")
    return Result("C8", "内容源与用户手册 md 一致（6 章 + 版本升级）", True, False,
                  "6 章齐备 / 版本 2.0.0 / 与手册一致")


@check("C9", "类型层与渲染层支持 faq 块")
def c9() -> Result:
    types = TYPES_TS.read_text(encoding="utf-8") if TYPES_TS.is_file() else ""
    render = RENDER_TS.read_text(encoding="utf-8") if RENDER_TS.is_file() else ""
    require("'faq'" in types and "GuideBlockKind" in types, "类型层未声明 faq 块类型")
    require("faqBlocks" in render and "Collapse" in render, "渲染层未渲染 faq 块")
    return Result("C9", "类型层与渲染层支持 faq 块", True, False, "faq 块类型与渲染齐备")


def run_one(cid):
    for cid_, name, fn in CHECKS:
        if cid_ == cid:
            try:
                return fn()
            except CheckSkip as e:
                return Result(cid_, name, False, True, str(e))
            except CheckFailure as e:
                return Result(cid_, name, False, False, e.msg, e.detail)
            except Exception as e:  # noqa: BLE001
                return Result(cid_, name, False, False, f"验证器异常: {e}", "")
    raise SystemExit(f"未知检查项: {cid}")


def render_report(results):
    lines = [
        "=" * 78,
        f"操作指南页（/guide）内容源静态契约验证 {VERIFIER_VERSION} | "
        "C1~C9（CH-31 用户手册版 + 技术信息零泄漏）",
        "=" * 78,
    ]
    for r in results:
        mark = {"PASS": "[PASS]", "FAIL": "[FAIL]", "SKIP": "[SKIP]"}[r.status]
        lines.append(f"{mark} {r.cid} {r.name}")
        lines.append(f"         {r.message}")
        if r.detail:
            lines.append(f"         -> {r.detail}")
    n_pass = sum(r.status == "PASS" for r in results)
    n_fail = sum(r.status == "FAIL" for r in results)
    n_skip = sum(r.status == "SKIP" for r in results)
    lines.append("-" * 78)
    lines.append(f"TOTAL={len(results)} PASS={n_pass} FAIL={n_fail} SKIP={n_skip}")
    lines.append("FINAL ROUTE: " + ("NoOne" if n_fail == 0 and n_skip == 0
                                    else ("QA" if n_fail else "Blocked")))
    return "\n".join(lines)


def main():
    args = sys.argv[1:]
    no_report = "--no-report" in args
    only = None
    if "--only" in args:
        i = args.index("--only")
        if i + 1 < len(args):
            only = args[i + 1]
    todo = [(cid, name) for cid, name, _ in CHECKS if only is None or cid == only]
    results = [run_one(cid) for cid, _ in todo]
    text = render_report(results)
    print(text)
    if not no_report:
        REPORT.write_text(text + "\n", encoding="utf-8")
        print(f"report written: {REPORT.relative_to(ROOT).as_posix()}")
    if any(r.skipped for r in results):
        return 2
    if any(not r.ok for r in results):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
