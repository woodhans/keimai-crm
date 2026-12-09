#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
操作指南页（/guide）内容源静态契约验证器
===============================================================
独立静态校验：实现 PRD（KM-PRD-2026-003 / CH-14 V2.3）附录 C 的
C1~C8 八项判定 + C9（文档-内容源-契约三方一致性）+ C10（内容源 ↔ 上游 PRD 附录 E 逐字一致），
产出可判定的 PASS/FAIL 报告。

★ 本脚本防的是什么错（每项校验的意图）：
  C1  章节 id 拼错 / 重复 / 漏写 / 多写 —— 目录锚点会指到不存在的章节。
      以及**渲染顺序**错（g13 应在末位，§12.5.2）。
  C2  章节的可见角色声明错 —— 用户看不到本该看到的章节，或看到不该看到的。
  C3  三段式（是什么/怎么做/注意什么）缺失 —— 说明书变成半截。
  C4  关联页写成不存在的路由，或指向当前角色进不去的页面
      —— 点「打开对应页面」被 AuthGuard 静默打回首页。
  C5  关联接口路径写错 —— 文档与系统漂移，读者照着找不到接口。
  C6  把后台尚未开放的能力写进正文 —— 读者去找一个根本不存在的入口。
  C7  正文里混入真实手机号 / 客户姓名 —— 敏感样例随前端包外泄。
  C8  指南页引入轮询 / 业务请求（破坏「纯静态零请求」契约）；
      路由条目被误加 requiredRole 门槛（会让 F5 后指南页打不开）。
  C9  设计文档与内容源的契约不一致 —— 现行契约少声明字段（engineer-3
      照此实现会 tsc 报错）／旧草案未标作废／渲染要求引用模型没有的字段。
      内容源只 import type，运行时发现不了这类错 ⇒ 必须机器化。

约束：
  * 仅 Python 3.13 标准库（re / json / subprocess / pathlib / dataclasses / sys / os）。
  * 不安装第三方包；不执行 pnpm install / tsc / npm build / docker。
  * 不修改任何源码文件；只在 tests/ 下写产出。
  * 唯一额外运行时是本机 Node 22（--experimental-strip-types 实跑 TS 常量
    做「真实语义」求值，不引入 npm 依赖，不执行 tsc）—— 与
    tests/verify_m1.py 采用的跨语言交叉验证同一套路。

用法：
    python tests/verify_guide_content.py                # 运行全部检查 + 落盘报告
    python tests/verify_guide_content.py --no-report     # 只打印，不写报告
    python tests/verify_guide_content.py --only C2       # 只跑某一项（调试用）

输出：
    tests/guide_content_verification_report.md  （真实运行结果，可重复生成）

判定口径：
  PASS  = 契约满足（真实断言）
  FAIL  = 契约不满足（记录 期望 vs 实际 + 定位）
  SKIP  = 前置产物缺失（内容源尚未落地等），如实标注，绝不冒充通过

退出码：
  0 = 全部 PASS（无 FAIL、无 SKIP）
  1 = 存在 FAIL
  2 = 存在 SKIP（前置产物缺失，无法判定）
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]

# --------------------------------------------------------------------------- #
# 验证器版本号 —— **唯一来源**，三处展示（docstring 抬头 / 报告落款 / 报告头）
# 都从这里拼，避免「脚本体已改、报告仍写旧版本」这种漂移。
#
# 为什么重要（PM 提出、架构师落地）：**版本号本身就是守卫状态的一部分** ——
# 负向自测记录（3/3 → 7/7）、断言变更历史都挂在版本上。若脚本体是 v1.2 而
# 报告落款 v1.0，日后回看报告无法判断「当时跑的是哪个版本」。
# ⇒ 改断言时**只改这一个常量**，报告会随下一次运行自动更新。
# --------------------------------------------------------------------------- #
VERIFIER_VERSION = "v1.4"

# 守卫集合的版本演进（供报告与交接记录追溯）：
#   v1.0 = C1~C8（PRD 附录 C 定稿表）
#   v1.1 = + C9（文档 ↔ 内容源 契约一致性）
#   v1.2 = + C9④ PRD 附录 C 侧 / C9⑤ 设计文档侧（**三方闭环**）
#   v1.3 = + 版本号单一来源常量（PM 提出）；**断言逻辑与 v1.2 完全一致**
#   v1.4 = + **C10** 内容源 ↔ 上游 PRD 附录 E 逐字一致（PM 裁决：常驻 / 单向 / 逐字全量 /
#          不降级 WARN / 不退化只校验条数）。C1~C9 断言逻辑与 v1.3 完全一致。

# 允许用环境变量把「被校验的仓库根」指向别处 —— 用于验证器自测沙箱，
# 也方便 QA 在临时工作副本上跑而不污染真实工作区。
# 未设置时行为与原来完全一致（指向本仓库）。
_OVERRIDE = os.environ.get("GUIDE_VERIFY_ROOT", "").strip()
if _OVERRIDE:
    ROOT = Path(_OVERRIDE).resolve()

ADMIN = ROOT / "apps" / "admin"
API_SRC = ROOT / "apps" / "api" / "src"
PAGES_DIR = ADMIN / "src" / "pages"
GUIDE_DIR = PAGES_DIR / "guide"
GUIDE_CONTENT_DIR = GUIDE_DIR / "content"
META_TS = ADMIN / "src" / "router" / "meta.ts"
SHARED_ERRORS = ROOT / "packages" / "shared" / "src" / "errors" / "error-codes.ts"
REPORT = ROOT / "tests" / "guide_content_verification_report.md"

# --------------------------------------------------------------------------- #
# 契约常量（来源：PRD §12.13 附录 C 定稿表 + §12.4.2 角色矩阵）
# --------------------------------------------------------------------------- #

ROLES = ("ADMIN", "SUPERVISOR", "SALES")

EXPECTED_CHAPTER_IDS = [f"g{i}" for i in range(14)]

# §12.13 C1 明文要求：「小节 id 满足 `^g\d{1,2}-s\d{1,2}$` 且全局唯一（26 个）」。
# 26 是 PRD V2.2 定稿数字（V2.0 的 27 已被修正为 26，见 §12.6.4 内容清单规模更正）。
EXPECTED_SECTION_COUNT = 26
SECTION_ID_RE = re.compile(r"g\d{1,2}-s\d{1,2}")

# §12.4.2 矩阵（14/13/10，严格嵌套）。硬编码而非从内容源推导 ——
# 若从内容源推导，校验就退化成了「自己和自己比」，防不住错。
EXPECTED_VISIBLE: dict[str, list[str]] = {
    "ADMIN": [f"g{i}" for i in range(14)],
    "SUPERVISOR": ["g0", "g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8",
                    "g9", "g10", "g12", "g13"],
    "SALES": ["g0", "g2", "g3", "g5", "g6", "g7", "g8", "g9", "g10", "g13"],
}

EXPECTED_BLOCK_KINDS = ("what", "how", "caution")


def chapter_order(cid: str) -> tuple[int, str]:
    """章节 id 的排序键：按 g 后面的**数字**排，而不是字符串序。

    字符串序会把 g10 排到 g2 之前（'1' < '2'），导致「集合相同」也判不相等。
    """
    m = re.fullmatch(r"g(\d+)", cid or "")
    return (int(m.group(1)) if m else 10**9, cid or "")

# C4：允许的关联页 = ROUTE_META 的 12 个既有 path；不含 /login、不含 /guide 自指。
FORBIDDEN_RELATED_PAGES = ("/login", "/guide")

# C6 第一道防线：未开放能力 -> 后台是否有对应页面目录。
# 判定基准是「apps/admin/src/pages/ 下有无对应页面」，**不是**「后端有无接口」——
# /returns 前端 api/return.ts 都封装好了只差页面、/calls 沟通页「通话」Tab 是
# Empty 占位，两者后端接口都真实存在，只看后端会误判为「已开放」。
UNOPENED_CAPABILITIES: dict[str, tuple[str, ...]] = {
    "阈值配置": ("threshold",),
    "通话明细": ("call",),
    "导出审批": ("export",),
    "微信验证管理": ("wechat",),
    "用户管理": ("user",),
    "回流记录查询": ("return",),
}
# C6 第二道防线：关键词黑名单（正文命中即失败，g1/g11 的 caution 有白名单例外）
UNOPENED_KEYWORDS = (
    "阈值配置", "通话明细", "导出审批", "微信验证", "用户管理", "回流记录",
)

# ★ 仅在**肯定语境**下才算违规（写出了「连续错误会锁定」这类教错用户的话）。
# PRD 附录 D 的 E5 明确要求：指南 g0 **不得**写「连续错误会被锁定」；
# 而 PRD 附录 E 的 g0-s1 又要求写「**当前无连续失败锁定**（E5）」——
# 即「如实否证未落地的能力」是**必须写的**，不是禁区。
AFFIRMATIVE_LOCK_PATTERNS = (
    "连续错误会锁定", "连续错误将被锁定", "失败将锁定", "连续失败会锁定",
    "锁定 15 分钟", "多次失败锁定",
)
# 否定语境标记：命中前若出现这些词，说明是在**否证**该能力 ⇒ 允许
NEGATION_MARKERS = ("无连续失败锁定", "当前无", "尚未开放", "未开放", "未落地", "不锁定")

# C7：疑似真实手机号。允许项目既有脱敏格式 138****2337（aes-gcm.service.ts mask()）。
PHONE_RE = re.compile(r"(?<!\d)1\d{10}(?!\d)")
MASKED_PHONE_RE = re.compile(r"\d{3}\*{4}\d{4}")

# C8②：指南页源码禁词（**注释里也算**，与 verify_m1.py 的 C8.5/C12.x 同口径）
GUIDE_SOURCE_FORBIDDEN = (
    "setInterval", "setTimeout", "useWsEvent",
    "apiGet", "apiPost", "apiPut", "apiDelete", "apiGetNullable", "apiPostVoid",
    "api/client", "axios",
)

# C8④：内容引用的错误码必须在 shared 的 ERROR_CODE 里有同名常量。
#
# ★ 必须**从 shared 源码动态解析**，不可手工枚举：
#   手工枚举会随 shared 新增错误码而漏（v1.4 时此表只有 18 个，
#   而 shared 实际已定义 46 个 —— 40915 等 28 个被判成「未登记」，
#   属于脚本自身的维护缺陷，不是内容源的问题）。
#   单一来源 = shared/src/errors/error-codes.ts ⇒ 永不漂移。
def _load_error_codes() -> dict[int, str]:
    """从 packages/shared/src/errors/error-codes.ts 解析 {数字码: 常量名}。"""
    src = SHARED_ERRORS.read_text(encoding="utf-8")
    found: dict[int, str] = {}
    for m in re.finditer(r"^\s+([A-Z][A-Z0-9_]*):\s*(\d{4,6}),", src, re.M):
        found[int(m.group(2))] = m.group(1)
    return found


ERROR_CODE_NAMES = _load_error_codes()


# --------------------------------------------------------------------------- #
# 结果模型（与 tests/verify_m1.py 同风格）
# --------------------------------------------------------------------------- #
@dataclass
class Result:
    cid: str
    title: str
    status: str                    # PASS / FAIL / SKIP
    expected: str = ""
    actual: str = ""
    loc: str = ""
    reason: str = ""
    details: list[str] = field(default_factory=list)


class CheckFailure(Exception):
    def __init__(self, expected, actual, loc: str = "", details: list[str] | None = None):
        self.expected, self.actual, self.loc = str(expected), str(actual), loc
        self.details = details or []
        super().__init__(f"expected={expected!r} actual={actual!r} loc={loc!r}")


class CheckSkip(Exception):
    def __init__(self, reason: str):
        self.reason = reason
        super().__init__(reason)


RESULTS: list[Result] = []
CHECKS: list[tuple[str, str, Callable[[], None]]] = []


def check(cid: str, title: str):
    def deco(fn: Callable[[], None]):
        CHECKS.append((cid, title, fn))
        return fn
    return deco


def require(cond: bool, expected, actual, loc: str = "", details: list[str] | None = None):
    if not cond:
        raise CheckFailure(expected, actual, loc, details)


def skip(reason: str):
    raise CheckSkip(reason)


# --------------------------------------------------------------------------- #
# 工具：Node 求值 TS 常量（真实语义，非正则猜测）
# --------------------------------------------------------------------------- #
_NODE_OK: bool | None = None


def node_available() -> bool:
    global _NODE_OK
    if _NODE_OK is None:
        try:
            r = subprocess.run(
                ["node", "--version"], capture_output=True, text=True, timeout=30
            )
            _NODE_OK = r.returncode == 0
        except (OSError, subprocess.SubprocessError):
            _NODE_OK = False
    return _NODE_OK


def node_eval_json(module_path: Path, export_names: list[str]) -> dict:
    """在 apps/admin 目录下用 Node 实跑 TS 模块，把指定导出求值成 JSON。

    为什么不写正则解析 TS：内容源是「结构化 TS 常量」，正则去猜对象边界
    极易被换行/嵌套/可选链式调用骗过；Node 直接 import 求值拿到的是**真实语义**
    （ROLE.ADMIN 会被解析成 'ADMIN' 字符串、as const 会被正确读出）。

    注意：传给 Node 的必须是 **file:// URL** —— Windows 下把 'F:\\...' 绝对路径
    直接喂给 ESM loader 会抛 ERR_UNSUPPORTED_ESM_URL_SCHEME（协议 'f:'）。
    """
    if not node_available():
        raise CheckSkip("本机无 Node 22，无法实跑 TS 内容源求值")

    spec = module_path.resolve().as_uri()
    script = (
        "import { %s } from '%s';\n"
        "const out = {};\n"
        "for (const n of [%s]) {\n"
        "  out[n] = (typeof eval(n) === 'undefined') ? null : eval(n);\n"
        "}\n"
        "process.stdout.write(JSON.stringify(out));\n"
    ) % (
        ", ".join(export_names),
        spec,
        ", ".join(f"'{n}'" for n in export_names),
    )
    try:
        r = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
            cwd=str(ADMIN), capture_output=True, text=True, timeout=90,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise CheckSkip(f"Node 执行失败：{exc}")
    if r.returncode != 0:
        err = (r.stderr or r.stdout).strip()
        # 模块不存在 = 前置产物缺失（SKIP），不是契约违约（FAIL）
        if "ERR_MODULE_NOT_FOUND" in err or "Cannot find module" in err:
            raise CheckSkip(f"待求值模块不存在或不可解析：{module_path.name}")
        raise CheckFailure(
            "Node 成功 import 内容源并输出 JSON",
            err[:400],
            loc=module_path.relative_to(ROOT).as_posix(),
        )
    try:
        return json.loads(r.stdout)
    except json.JSONDecodeError as exc:
        raise CheckFailure(
            "Node 输出可解析的 JSON", f"{exc}: {r.stdout[:200]}"
        )


# --------------------------------------------------------------------------- #
# 内容源定位
# --------------------------------------------------------------------------- #
_CONTENT_MODULE: Path | None = None
_CONTENT_JSON: dict | None = None


def find_content_module() -> Path:
    """定位内容源聚合入口。

    约定：content/index.ts 导出 GUIDE_DOCUMENT（PRD §12.8 的 barrel 约定）。
    若文件名不同，按「content 目录下唯一导出了含 chapters 字段常量的 .ts」兜底。
    """
    global _CONTENT_MODULE
    if _CONTENT_MODULE is not None:
        return _CONTENT_MODULE
    if not GUIDE_CONTENT_DIR.is_dir():
        skip(f"内容源目录尚未落地：{GUIDE_CONTENT_DIR.relative_to(ROOT).as_posix()}")
    cands = sorted(GUIDE_CONTENT_DIR.glob("*.ts"))
    if not cands:
        skip(f"内容源目录为空：{GUIDE_CONTENT_DIR.relative_to(ROOT).as_posix()}")
    preferred = GUIDE_CONTENT_DIR / "index.ts"
    if preferred.is_file():
        _CONTENT_MODULE = preferred
        return _CONTENT_MODULE
    # 兜底：找含 'chapters' 字样的 .ts
    for c in cands:
        if "chapters" in c.read_text(encoding="utf-8"):
            _CONTENT_MODULE = c
            return _CONTENT_MODULE
    skip("未找到内容源聚合入口（期望 content/index.ts 导出含 chapters 的常量）")


def load_chapters() -> list[dict]:
    """返回内容源的章节数组。"""
    global _CONTENT_JSON
    if _CONTENT_JSON is not None:
        return _CONTENT_JSON["chapters"]
    mod = find_content_module()
    txt = mod.read_text(encoding="utf-8")
    export = None
    for name in ("GUIDE_DOCUMENT", "GUIDE_CHAPTERS", "DOCUMENT", "CHAPTERS"):
        if re.search(rf"\b{name}\b", txt):
            export = name
            break
    if export is None:
        m = re.search(r"export\s+const\s+([A-Za-z_$][\w$]*)\s*[:=]", txt)
        if m:
            export = m.group(1)
    if export is None:
        skip("内容源入口未导出可识别的章节常量")
    out = node_eval_json(mod, [export])
    doc = out.get(export)
    if doc is None:
        skip(f"内容源导出的 {export} 求值为 null（可能未导出该名字）")
    chapters = doc.get("chapters") if isinstance(doc, dict) else doc
    if not isinstance(chapters, list):
        skip(f"内容源 {export}.chapters 不是数组（实际 {type(chapters).__name__}）")
    _CONTENT_JSON = {"chapters": chapters, "doc": doc}
    return chapters


# --------------------------------------------------------------------------- #
# C1 章节 id 唯一连续 + roles 合法
# --------------------------------------------------------------------------- #
@check("C1", "章节 id 唯一连续 + 渲染顺序 + 小节 id + roles 取值合法")
def c1_ids_and_roles() -> None:
    chapters = load_chapters()
    ids = [c.get("id") for c in chapters]
    detail = []
    # 1.1 id 集合恰 = g0..g13
    got = sorted(x for x in ids if isinstance(x, str))
    want = sorted(EXPECTED_CHAPTER_IDS)
    require(
        got == want,
        f"id 集合 = {want}",
        f"实际 = {got}",
        loc="content chapters[].id",
        details=detail + [f"缺: {sorted(set(want)-set(got))}", f"多: {sorted(set(got)-set(want))}"],
    )
    # 1.2 无重复（集合相等已排除「多」，这里再显式断言重复）
    dup = [x for x in set(got) if got.count(x) > 1]
    require(not dup, "章节 id 无重复", f"重复 = {sorted(dup)}", loc="content chapters[].id")
    # 1.2a **小节 id**（sectionId）：PRD §12.13 C1 明文要求 ——
    #   「小节 id 满足 `^g\d{1,2}-s\d{1,2}$` 且全局唯一（26 个）」。
    #   此前脚本只校验章节 id ⇒ 漏实现了 PRD 明文要求的一半（阶段一曾裁决
    #   「小节 id 不进运行时模型」，但阶段三内容源实际已按小节落块并带 sectionId，
    #   且现行契约 §12.6.3 已声明该字段 ⇒ 该裁决已被后续事实取代）。
    #
    #   「全局唯一」的正确口径：**26 个不同的 id**，每个 id 恰好落在它自己小节的
    #   `how` 块 + `caution` 块上（同一小节两处引用同一 id —— 这是内容模型的
    #   正常形态，不是重复）。真正要防的是「同一个 id 被两个不同小节复用」。
    sec_owner: dict[str, set[tuple[str, str]]] = {}
    for c in chapters:
        cid = c.get("id")
        for bi, b in enumerate(c.get("blocks") or []):
            if not isinstance(b, dict):
                continue
            sid = b.get("sectionId")
            if sid is None:
                continue  # what 块按设计无 sectionId（§12.6.3 契约：sectionId 可选）
            require(
                isinstance(sid, str) and bool(SECTION_ID_RE.fullmatch(sid)),
                f"小节 id 匹配 {SECTION_ID_RE.pattern}",
                f"实际 = {sid!r}",
                loc=f"{cid}.blocks[{bi}].sectionId",
            )
            sec_owner.setdefault(sid, set()).add((str(cid), str(b.get("kind"))))
    # ① id 数恰为 26（PRD 定稿数字）
    require(
        len(sec_owner) == EXPECTED_SECTION_COUNT,
        f"小节 id 恰 {EXPECTED_SECTION_COUNT} 个（PRD §12.13 C1 定稿数字）",
        f"实际 = {len(sec_owner)} 个：{sorted(sec_owner)}",
        loc="content blocks[].sectionId",
    )
    # ② 同一 id 不得被两个不同小节复用（同一小节的 how + caution 共用是正常的）
    shared = {sid: sorted(o) for sid, o in sec_owner.items() if len({c for c, _ in o}) > 1}
    require(
        not shared,
        "同一小节 id 不被两个不同章节/小节复用",
        f"复用 = {shared}",
        loc="content blocks[].sectionId",
        details=["每个小节 id 应只属于一个章节的小节（how + caution 共用同一 id 属正常）"],
    )
    # ③ 每个 id 恰好被 2 个块引用（该小节的 how + caution）—— 缺一个说明漏写
    bad_refs = {sid: sorted(o) for sid, o in sec_owner.items() if len(o) != 2}
    require(
        not bad_refs,
        "每个小节 id 恰被 2 个块引用（how + caution）",
        f"异常 = {bad_refs}",
        loc="content blocks[].sectionId",
        details=["how/caution 成对出现；只出现一次说明漏写了其中一段"],
    )
    # ④ **配对邻接**：每个 `how` 块后面紧跟同 sectionId 的 `caution` 块。
    #    ③ 只查「出现 2 次」—— 若两个小节的 id 被**对调**（how↔caution 错位），
    #    出现次数仍是 2 ⇒ ③ 查不出；「相邻且同 id」才能查出来。
    #    （本项是在一次真实负向自测中，内容源 id 对调被它抓到后补上的。）
    for c in chapters:
        cid = c.get("id")
        blks = [b for b in (c.get("blocks") or []) if isinstance(b, dict)]
        for i, b in enumerate(blks):
            if b.get("kind") != "how":
                continue
            nxt = blks[i + 1] if i + 1 < len(blks) else None
            require(
                nxt is not None
                and nxt.get("kind") == "caution"
                and nxt.get("sectionId") == b.get("sectionId"),
                "每个 how 块后紧跟同 sectionId 的 caution 块",
                f"how({b.get('sectionId')}) 之后是 "
                f"{(nxt.get('kind'), nxt.get('sectionId')) if nxt else 'END'}",
                loc=f"{cid}.blocks[{i}]",
                details=["how 与 caution 必须成对相邻且共享同一小节 id"],
            )
    # 1.2b **渲染顺序**必须按 g 后数字升序（g0→g13）。
    # 目录（Anchor）与右侧卡片都按数组顺序渲染，PRD §12.5.2 要求 g13（常见问题）在末位。
    # 文件按主题拆分（g13 寄居 common.ts）⇒ 若按文件顺序拼装，FAQ 章会插到 g1/g2 之间。
    # 只校验「id 集合」防不住这个错 —— 必须额外断言**数组顺序**。
    got_seq = [x for x in ids if isinstance(x, str)]
    want_seq = list(EXPECTED_CHAPTER_IDS)
    require(
        got_seq == want_seq,
        "渲染顺序 = g0→g13 升序",
        f"实际 = {got_seq}",
        loc="content chapters[]（数组顺序）",
        details=detail + [
            f"期望 = {want_seq}",
            "章节文件按主题拆分，聚合入口必须按 id 数字升序排序后再渲染",
        ],
    )
    # 1.3 章节级 roles 合法
    for c in chapters:
        cid = c.get("id")
        roles = c.get("roles")
        require(
            isinstance(roles, list) and len(roles) > 0,
            "roles 为非空数组", f"实际 = {roles!r}", loc=f"{cid}.roles",
        )
        bad = [r for r in roles if r not in ROLES]
        require(not bad, f"roles ⊆ {list(ROLES)}", f"非法值 = {bad}", loc=f"{cid}.roles")
        require(
            len(set(roles)) == len(roles),
            "roles 无重复", f"实际 = {roles!r}", loc=f"{cid}.roles",
        )
    # 1.4 块级 roles 合法
    for c in chapters:
        cid = c.get("id")
        blocks = c.get("blocks")
        if not isinstance(blocks, list):
            continue
        for bi, b in enumerate(blocks):
            roles = b.get("roles")
            require(
                isinstance(roles, list) and len(roles) > 0,
                "块 roles 为非空数组", f"实际 = {roles!r}",
                loc=f"{cid}.blocks[{bi}].roles",
            )
            bad = [r for r in roles if r not in ROLES]
            require(
                not bad, f"块 roles ⊆ {list(ROLES)}", f"非法值 = {bad}",
                loc=f"{cid}.blocks[{bi}].roles",
            )


# --------------------------------------------------------------------------- #
# C2 可见数 14/13/10 + 嵌套断言
# --------------------------------------------------------------------------- #
@check("C2", "可见章节数 14/13/10 + 嵌套 SALES⊆SUPERVISOR⊆ADMIN")
def c2_counts_and_nesting() -> None:
    chapters = load_chapters()
    actual: dict[str, list[str]] = {}
    for role in ROLES:
        actual[role] = sorted(
            c["id"] for c in chapters
            if isinstance(c.get("roles"), list) and role in c["roles"]
        )
    for role in ROLES:
        # 比较必须按**章节序号**排序，不能按字符串排序 ——
        # 字符串序会把 g10 排到 g2 前面，导致「集合相同」也判不相等。
        want_ord = sorted(EXPECTED_VISIBLE[role], key=chapter_order)
        got_ord = sorted(actual[role], key=chapter_order)
        require(
            got_ord == want_ord,
            f"{role} 可见 = {want_ord}（{len(want_ord)} 章）",
            f"{role} 实际 = {got_ord}（{len(got_ord)} 章）",
            loc=f"content chapters[].roles（按 {role} 过滤）",
        )
    # 嵌套断言：SALES ⊆ SUPERVISOR ⊆ ADMIN
    for lower, upper in (("SALES", "SUPERVISOR"), ("SUPERVISOR", "ADMIN")):
        extra = sorted(set(actual[lower]) - set(actual[upper]), key=chapter_order)
        require(
            not extra,
            f"{lower} ⊆ {upper}",
            f"越界章节 = {extra}",
            loc="content chapters[].roles",
        )


# --------------------------------------------------------------------------- #
# C3 三段式块齐备
# --------------------------------------------------------------------------- #
@check("C3", "每章三段齐备：what/how/caution 各非空，how 每条为单句可执行动作")
def c3_blocks() -> None:
    """C3 判定（对齐 PRD §12.13 定稿表 + §12.4.3 块级角色差异）。

    注意：块数**不要求恰为 3**。同一章内可出现多个同 kind 的块，
    用不同 roles 表达块级差异（PRD §12.4.3，如 g2 有 ADMIN+SUP / ALL / ADMIN 三组）。
    因此判定为：每种 kind 至少 1 块、每块 items 非空、每块 roles 合法非空。
    """
    chapters = load_chapters()
    for c in chapters:
        cid = c.get("id")
        blocks = c.get("blocks")
        require(
            isinstance(blocks, list), "blocks 为数组", f"实际 = {type(blocks).__name__}",
            loc=f"{cid}.blocks",
        )
        kinds = {b.get("kind") for b in blocks}
        missing = sorted(set(EXPECTED_BLOCK_KINDS) - kinds)
        require(
            not missing,
            f"kind 覆盖 {sorted(EXPECTED_BLOCK_KINDS)}",
            f"缺失 = {missing}",
            loc=f"{cid}.blocks[].kind",
        )
        for bi, b in enumerate(blocks):
            kind = b.get("kind")
            require(
                kind in EXPECTED_BLOCK_KINDS,
                f"kind ∈ {list(EXPECTED_BLOCK_KINDS)}", f"实际 = {kind!r}",
                loc=f"{cid}.blocks[{bi}].kind",
            )
            # 块级 roles 必须合法、非空（块级差异的载体）
            broles = b.get("roles")
            require(
                isinstance(broles, list) and len(broles) > 0,
                "块 roles 为非空数组", f"实际 = {broles!r}", loc=f"{cid}.blocks[{bi}].roles",
            )
            bad = [r for r in broles if r not in ROLES]
            require(
                not bad, f"块 roles ⊆ {list(ROLES)}", f"非法值 = {bad}",
                loc=f"{cid}.blocks[{bi}].roles",
            )
            items = b.get("items")
            require(
                isinstance(items, list) and len(items) > 0,
                "块 items 非空", f"实际 = {items!r}", loc=f"{cid}.blocks[{bi}].items",
            )
            for ii, it in enumerate(items):
                require(
                    isinstance(it, str) and it.strip() != "",
                    "块 items 每条为非空字符串", f"第 {ii+1} 条 = {it!r}",
                    loc=f"{cid}.blocks[{bi}].items[{ii}]",
                )
            if kind == "how":
                # how 的每条必须是单句可执行动作：不得含换行
                for ii, it in enumerate(items):
                    require(
                        "\n" not in it and "\r" not in it,
                        "how 每条为单句（不含换行）", f"第 {ii+1} 条含换行 = {it!r}",
                        loc=f"{cid}.blocks[{bi}].items[{ii}]",
                    )


# --------------------------------------------------------------------------- #
# C4 relatedPages 存在性 + 全体角色可达
# --------------------------------------------------------------------------- #
# PRD §12.4.2 的「章节 → 主页面」映射，用于 C4 的语义提示（PM §2.1 建议的可选增强）。
CHAPTER_MAIN_PAGE: dict[str, str] = {
    "g0": "/login", "g1": "/", "g2": "/customers", "g3": "/pool", "g4": "/tasks",
    "g5": "/tags", "g6": "/communications", "g7": "/performance/rules",
    "g8": "/performance/results", "g9": "/templates", "g10": "/templates/my",
    "g11": "/templates/custody", "g12": "/logs", "g13": "",
}
# 语义提示收集器（可达但与主页面不符时提示，**不判 FAIL**，避免过拟合）
SEMANTIC_HINTS: list[str] = []


def route_meta() -> list[dict]:
    out = node_eval_json(META_TS, ["ROUTE_META"])
    metas = out.get("ROUTE_META")
    if not isinstance(metas, list):
        skip("未能从 router/meta.ts 求得 ROUTE_META 数组")
    return metas


def role_allows(actor: str, required: str) -> bool:
    """复刻 packages/shared/src/enums/role.enum.ts 的 roleAllows（超集语义）。

    ADMIN ⊇ SUPERVISOR ⊇ SALES。**注意**：这是**页面准入**语义，
    与内容归属的**精确匹配**语义不同（内容用 roles.includes(role)）。
    """
    superset = {
        "ADMIN": ("ADMIN", "SUPERVISOR", "SALES"),
        "SUPERVISOR": ("SUPERVISOR", "SALES"),
        "SALES": ("SALES",),
    }
    return required in superset.get(actor, ())


@check("C4", "relatedPages 存在性 + 对本章 roles 均可达")
def c4_related_pages() -> None:
    """C4 判定（PM V2.3 裁决：按**章节 roles** 判，不做块级页面映射）。

    理由（PM 三条）：
      ① 章节级 relatedPages 表达「这一章讲的是哪个页面」，是章节的语义属性；
      ② 运行时渲染的也是章节级（章节头部「打开该页面」按钮用章节的 pages）
         ⇒ 校验口径必须与渲染口径一致，否则出现「校验说可达、渲染却进不去」的缺口；
      ③ 不引入「哪个块引用了哪个 page」的映射结构。

    逐元素校验：
      - path ∈ ROUTE_META 的 12 个既有 path（不含 /login、不含 /guide 自指）
      - 目标页 requiredRole 对**本章 roles** 每个角色 roleAllows 通过
    空数组天然通过（无元素可校验）——豁免是特例，空数组是通例。
    """
    chapters = load_chapters()
    metas = route_meta()
    by_path = {m.get("path"): m for m in metas}
    legal = sorted(p for p in by_path if p)

    for c in chapters:
        cid = c.get("id")
        pages = c.get("relatedPages")
        roles = c.get("roles") or []
        require(
            isinstance(pages, list),
            "relatedPages 为数组", f"实际 = {type(pages).__name__}", loc=f"{cid}.relatedPages",
        )
        for p in pages:
            require(
                isinstance(p, str), "relatedPages 每条为字符串", f"实际 = {p!r}",
                loc=f"{cid}.relatedPages",
            )
            require(
                p not in FORBIDDEN_RELATED_PAGES,
                f"不含 {list(FORBIDDEN_RELATED_PAGES)}", f"实际含 = {p!r}",
                loc=f"{cid}.relatedPages",
            )
            require(
                p in by_path,
                f"path ∈ ROUTE_META 的 {len(legal)} 个既有 path",
                f"未命中 = {p!r}（合法集合 = {legal}）",
                loc=f"{cid}.relatedPages",
            )
            required = by_path[p].get("requiredRole")
            if required is None:
                continue
            unreachable = [r for r in roles if not role_allows(r, required)]
            require(
                not unreachable,
                f"目标页 requiredRole={required} 对本章 roles 全部角色可达",
                f"不可达角色 = {unreachable}（本章 roles = {roles}）",
                loc=f"{cid}.relatedPages[{p}]",
            )
            # 语义提示（PM §2.1 建议的轻量断言）：可达但与该章主页面不符时提示。
            # **不判 FAIL**（避免过拟合），仅在报告里给出线索供人工核对。
            main_page = CHAPTER_MAIN_PAGE.get(cid, "")
            if main_page.startswith("/") and p != main_page:
                SEMANTIC_HINTS.append(
                    f"{cid}.relatedPages 含 {p!r}，但该章主页面是 {main_page!r}"
                    f"（可达但语义可疑，请核对是否应为 {main_page!r}）"
                )


# --------------------------------------------------------------------------- #
# C5 relatedApis 可命中后端 controller
# --------------------------------------------------------------------------- #
def backend_paths() -> set[str]:
    """从 apps/api/src/modules/**/controller.ts 提取真实接口路径。

    一个文件可能有多个 @Controller 类（如 tag.controller.ts 同时有 'tags' 与
    'customers/:id/tags'）⇒ 按 @Controller 出现位置切段，逐段提取方法装饰器。
    """
    paths: set[str] = set()
    for f in sorted((API_SRC / "modules").rglob("*.controller.ts")):
        txt = f.read_text(encoding="utf-8")
        marks = list(re.finditer(r"@Controller\(\s*'([^']*)'\s*\)", txt))
        for i, m in enumerate(marks):
            base = m.group(1)
            seg_end = marks[i + 1].start() if i + 1 < len(marks) else len(txt)
            seg = txt[m.end():seg_end]
            for mm in re.finditer(r"@(Get|Post|Put|Delete|Patch)\(\s*(?:'([^']*)')?\s*\)", seg):
                sub = mm.group(2) or ""
                paths.add(f"/{base}" + (f"/{sub}" if sub else ""))
    return paths


def normalize_api_path(p: str) -> str:
    """归一化：去尾斜杠；:id 与 ${id} 视为同段。"""
    q = p.strip().rstrip("/")
    q = re.sub(r"\$\{[^}]+\}", ":id", q)
    q = re.sub(r":[A-Za-z_]\w*", ":id", q)
    return q


@check("C5", "relatedApis 均能在后端 controller 装饰器中找到")
def c5_related_apis() -> None:
    chapters = load_chapters()
    real = {normalize_api_path(p) for p in backend_paths()}
    for c in chapters:
        cid = c.get("id")
        apis = c.get("relatedApis")
        require(
            isinstance(apis, list), "relatedApis 为数组", f"实际 = {type(apis).__name__}",
            loc=f"{cid}.relatedApis",
        )
        for a in apis:
            require(
                isinstance(a, str), "relatedApis 每条为字符串", f"实际 = {a!r}",
                loc=f"{cid}.relatedApis",
            )
            require(
                not a.startswith("/api/"),
                "relatedApis 不含 /api/v1 前缀（前缀由 axios baseURL 拼接）",
                f"实际 = {a!r}",
                loc=f"{cid}.relatedApis",
            )
            na = normalize_api_path(a)
            require(
                na in real,
                f"归一化后命中后端 controller（共 {len(real)} 条）",
                f"未命中 = {a!r}（归一化 = {na!r}）",
                loc=f"{cid}.relatedApis",
            )


# --------------------------------------------------------------------------- #
# C6 无未开放能力
# --------------------------------------------------------------------------- #
def chapter_text(c: dict) -> tuple[str, str]:
    """返回 (章节正文, caution 段正文)。用于黑名单与白名单判定。

    最终内容模型：每个块统一用 `items: string[]` 承载该 kind 的文本，
    不再区分 paragraphs / steps / cautions 三个字段。
    """
    body_parts: list[str] = []
    caution_parts: list[str] = []
    for b in c.get("blocks") or []:
        kind = b.get("kind")
        texts = [t for t in (b.get("items") or []) if isinstance(t, str)]
        joined = "\n".join(texts)
        body_parts.append(joined)
        if kind == "caution":
            caution_parts.append(joined)
    return "\n".join(body_parts), "\n".join(caution_parts)


@check("C6", "正文不含未开放能力（第一道：前端无页面；第二道：关键词黑名单）")
def c6_unopened() -> None:
    chapters = load_chapters()
    # 第一道防线：确认这些能力确实在前端没有页面（若将来开放了，脚本需同步更新）
    page_dirs = sorted(d.name.lower() for d in PAGES_DIR.iterdir() if d.is_dir()) \
        if PAGES_DIR.is_dir() else []
    for cap, keys in UNOPENED_CAPABILITIES.items():
        hit = [d for d in page_dirs if any(k in d for k in keys)]
        require(
            not hit,
            f"「{cap}」在前端无对应页面目录（属未开放能力）",
            f"已存在页面目录 = {hit} —— 若该能力已开放，需同步更新本脚本的未开放清单",
            loc=f"apps/admin/src/pages/",
        )
    # 第二道防线：关键词黑名单（g1/g11 的 caution 有白名单例外）
    for c in chapters:
        cid = c.get("id")
        body, caution = chapter_text(c)
        for kw in UNOPENED_KEYWORDS:
            if kw not in body:
                continue
            # 白名单：仅 g1 / g11 的 caution 段内允许「尚未开放」成组表述
            if cid in ("g1", "g11") and kw in caution and "尚未开放" in caution:
                continue
            require(
                False,
                f"正文不含未开放能力关键词 {kw!r}",
                f"{cid} 正文命中 = {kw!r}",
                loc=f"{cid} 正文",
            )
        # 肯定语境下的「失败锁定」表述（E5：不得教错用户）
        for pat in AFFIRMATIVE_LOCK_PATTERNS:
            if pat not in body:
                continue
            idx = body.find(pat)
            window = body[max(0, idx - 12):idx]
            if any(marker in window for marker in NEGATION_MARKERS):
                continue
            require(
                False,
                f"正文不含肯定语境的失败锁定表述 {pat!r}（E5：不得教错用户）",
                f"{cid} 正文命中 = {pat!r}（前置语境 = {window!r}）",
                loc=f"{cid} 正文",
            )


# --------------------------------------------------------------------------- #
# C7 无疑似手机号
# --------------------------------------------------------------------------- #
@check("C7", "正文无疑似真实手机号（允许既有脱敏格式 138****2337）")
def c7_phone() -> None:
    chapters = load_chapters()
    for c in chapters:
        cid = c.get("id")
        # 先剥掉 relatedPages / relatedApis 再扫正文（路径里的数字不是手机号）
        body, _ = chapter_text(c)
        scrubbed = re.sub(r"\d{3}\*{4}\d{4}", "<masked-phone>", body)
        hits = PHONE_RE.findall(scrubbed)
        require(
            not hits,
            "正文无连续 11 位手机号",
            f"{cid} 命中 = {hits}",
            loc=f"{cid} 正文",
        )
        # 脱敏格式本身是允许的，但形态要对（避免 138****233 之类漏网）
        for m in MASKED_PHONE_RE.findall(body):
            require(
                len(m) == 11 and m[3:7] == "****",
                "脱敏手机号形如 138****2337", f"实际 = {m!r}", loc=f"{cid} 正文",
            )


# --------------------------------------------------------------------------- #
# C8 指南接入形态 + 内容自洽
# --------------------------------------------------------------------------- #
@check("C8", "指南接入形态（无 requiredRole + 末位 + 零请求）+ 内容自洽 + 错误码可查")
def c8_shape_and_self_consistency() -> None:
    # 8① ROUTE_META 指南条目：无 requiredRole 键（**键缺失**，非值为 undefined）+ 位于末尾
    meta_txt = META_TS.read_text(encoding="utf-8") if META_TS.is_file() else ""
    if not meta_txt:
        skip(f"路由 meta 不存在：{META_TS.relative_to(ROOT).as_posix()}")
    metas = route_meta()
    guide_idx = [i for i, m in enumerate(metas) if m.get("path") == "/guide"]
    require(
        len(guide_idx) == 1,
        "ROUTE_META 中恰有 1 条 /guide 条目",
        f"实际 = {len(guide_idx)} 条",
        loc="apps/admin/src/router/meta.ts",
    )
    # 关键：断言**键缺失**，而不是值为 undefined。
    # 用「键是否出现在该条目源码文本中」判定，比 Object.hasOwnProperty 更严 ——
    # 写成 `requiredRole: undefined` 同样会让键存在，必须 FAIL。
    entry_src = extract_meta_entry_source(meta_txt)
    require(
        entry_src is not None,
        "能从 meta.ts 定位 /guide 条目源码",
        "未定位到",
        loc="apps/admin/src/router/meta.ts",
    )
    require(
        "requiredRole" not in entry_src,
        "/guide 条目**不含** requiredRole 键（键缺失，非值为 undefined）",
        f"条目源码含 requiredRole：{entry_src.strip()[:160]}",
        loc="apps/admin/src/router/meta.ts",
    )
    gi = guide_idx[0]
    require(
        gi == len(metas) - 1,
        "/guide 是 ROUTE_META 的最后一条（菜单最末位）",
        f"实际下标 = {gi}，数组长度 = {len(metas)}",
        loc="apps/admin/src/router/meta.ts",
    )

    # 8② 指南页源码无轮询 / 无业务请求（**注释里也算**）
    if not GUIDE_DIR.is_dir():
        skip(f"指南页目录尚未落地：{GUIDE_DIR.relative_to(ROOT).as_posix()}")
    hits: list[str] = []
    for f in sorted(GUIDE_DIR.rglob("*.ts")) + sorted(GUIDE_DIR.rglob("*.tsx")):
        if f.name.endswith(".d.ts"):
            continue
        txt = f.read_text(encoding="utf-8")
        for w in GUIDE_SOURCE_FORBIDDEN:
            if re.search(rf"\b{re.escape(w)}\b", txt):
                hits.append(f"{f.relative_to(ROOT).as_posix()}: {w}")
    require(
        not hits,
        "指南页源码无 setInterval/setTimeout/useWsEvent/业务 API 调用（含注释）",
        f"命中 = {hits}",
        loc="apps/admin/src/pages/guide/**",
    )

    # 8③ 内容自洽（机器可判的部分）：contentVersion 存在且形如 x.y.z；每章 updatedAt 为 ISO 日期
    chapters = load_chapters()
    doc = _CONTENT_JSON.get("doc") if _CONTENT_JSON else None
    if isinstance(doc, dict):
        cv = doc.get("contentVersion")
        require(
            isinstance(cv, str) and re.fullmatch(r"\d+\.\d+\.\d+", cv),
            "contentVersion 形如 x.y.z", f"实际 = {cv!r}",
            loc="content.contentVersion",
        )
    for c in chapters:
        cid = c.get("id")
        ua = c.get("updatedAt")
        require(
            isinstance(ua, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", ua),
            "updatedAt 形如 YYYY-MM-DD", f"实际 = {ua!r}", loc=f"{cid}.updatedAt",
        )

    # 8④ 引用的错误码在 shared 的 ERROR_CODE 里有同名常量
    if not SHARED_ERRORS.is_file():
        skip(f"shared 错误码文件不存在：{SHARED_ERRORS.relative_to(ROOT).as_posix()}")
    shared_txt = SHARED_ERRORS.read_text(encoding="utf-8")
    for code, name in ERROR_CODE_NAMES.items():
        require(
            re.search(rf"\b{name}\b\s*:", shared_txt) is not None,
            f"shared ERROR_CODE 含 {name} = {code}",
            f"未找到常量 {name}",
            loc="packages/shared/src/errors/error-codes.ts",
        )
    # 指南正文引用的错误码数字必须在已知集合内（指南不新增任何错误码）
    known = set(ERROR_CODE_NAMES)
    for c in chapters:
        cid = c.get("id")
        body, _ = chapter_text(c)
        for m in re.finditer(r"\b(4\d{4})\b", body):
            require(
                int(m.group(1)) in known,
                f"引用的错误码属于 shared 既有集合（指南不新增错误码）",
                f"{cid} 引用了未登记错误码 = {m.group(1)}",
                loc=f"{cid} 正文",
            )


def extract_meta_entry_source(meta_txt: str) -> str | None:
    """从 meta.ts 源码里抠出 /guide 那一条对象字面量（含大括号）。

    目的：判定「requiredRole 键是否真的缺失」——写成 `requiredRole: undefined`
    时键是存在的，必须 FAIL；而 JSON 化后两者都变成没有该键，判不出来。
    """
    m = re.search(r"\{\s*path\s*:\s*'/guide'.*?\}", meta_txt, re.S)
    if m:
        return m.group(0)
    m = re.search(r"\{[^{}]*'/guide'[^{}]*\}", meta_txt, re.S)
    return m.group(0) if m else None


# --------------------------------------------------------------------------- #
# C9 文档-内容源契约一致性（PM 提议的 G2/G3 机器化）
# --------------------------------------------------------------------------- #
# 防的是 D2/D3 的复发：
#   D2 —— 设计文档同时存在两套 GuideBlock 契约（现行 items 模型 vs 旧草案
#         paragraphs/steps/cautions 模型），engineer-3 照旧草案实现 ⇒ tsc 报错。
#   D3 —— 渲染要求引用了内容模型未提供的字段（`Alert type={level}`）。
#
# 为什么必须机器化：内容源只 `import type`，**运行时无法发现契约不符**，
# 这类不一致只能靠文档标记兜住 —— 而「靠人记得看标记」正是 D2/D3 的成因。
#
# 判定方式：扫 docs/system_design.md 的章节切分，
#   ① 现行契约小节（§12.6.3「引擎师-3 需实现的 types.ts 契约」）声明的字段集
#      必须 ⊇ 内容源实际使用的字段集 —— 少一个字段 ⇒ engineer-3 的 tsc 会报错；
#   ② 含旧契约字段名（paragraphs/steps/cautions/GuideStep/GuideCaution/GuideImage）
#      的小节，**必须带作废/取代标记** —— 否则会被误当成现行契约照着实现；
#   ③ 渲染要求（§12.3.2 组件形态表）不得引用内容模型未提供的字段。
#
# 注意：这里刻意**只判「文档声明 ⊇ 内容源实际使用」这一个方向**，
# 不判反向（文档多声明一个字段不算错）—— 反向会误报（文档常会顺带说明可选字段）。

DESIGN_DOC = ROOT / "docs" / "system_design.md"

# PRD 增量文档（操作指南页面的需求定稿）—— 附录 C 是「校验脚本的权威定义」。
# 它与设计文档（实现的权威定义）**彼此不会互相发现漂移** ⇒ 必须一并纳入交叉校验。
PRD_DOC = ROOT / "docs" / "产品需求_增量V2.0.md"

# 旧契约（阶段一草案）的字段名与类型名。出现即意味着「有人在照旧草案实现」。
LEGACY_FIELDS = ("paragraphs", "steps", "cautions")
LEGACY_TYPES = ("GuideStep", "GuideCaution", "GuideImage")

# 作废/取代标记：命中任一即认为该小节已被显式声明作废。
DEPRECATION_MARKERS = ("作废", "取代", "废弃", "已弃用")

# 现行契约小节的标题特征（§12.6.3）。
CURRENT_CONTRACT_MARKER = "types.ts` 契约"

# 渲染要求小节（§12.3.2 组件形态定稿）。
RENDER_SPEC_MARKER = "12.3.2 组件形态定稿"


def split_sections(txt: str) -> list[tuple[str, str]]:
    """把 markdown 切成 [(小节标题, 小节正文)]；正文含标题行本身。

    以 ATX 标题（## / ### / ####）为切分点 —— 指南相关的说明都挂在
    二/三级标题下，按标题切能保证「某小节是否带作废标记」判定正确。
    """
    lines = txt.split("\n")
    marks = [i for i, l in enumerate(lines) if re.match(r"^#{2,4}\s", l)]
    out: list[tuple[str, str]] = []
    for n, i in enumerate(marks):
        end = marks[n + 1] if n + 1 < len(marks) else len(lines)
        out.append((lines[i], "\n".join(lines[i:end])))
    return out


def content_source_fields() -> dict[str, set[str]]:
    """内容源实际使用的字段集（按层级）。

    真实语义：从 Node 求值出的章节对象上取 key —— 而不是正则猜字段名。
    `what` 块没有 `sectionId`、`how`/`caution` 块有 ⇒ 取并集才是「内容源用到的字段」。
    """
    chapters = load_chapters()
    ch_fields: set[str] = set()
    blk_fields: set[str] = set()
    for c in chapters:
        ch_fields |= set(c.keys())
        for b in c.get("blocks") or []:
            if isinstance(b, dict):
                blk_fields |= set(b.keys())
    return {"GuideChapter": ch_fields, "GuideBlock": blk_fields}


def parse_iface_fields(body: str, iface: str) -> set[str] | None:
    """从一段 markdown 里抽出 `export interface <iface> { ... }` 的字段名集合。

    只取该 interface 自己的花括号块（不跨出）—— 避免把后续 interface 的字段算进来。
    """
    m = re.search(rf"export\s+interface\s+{iface}\s*\{{", body)
    if not m:
        return None
    i = m.end() - 1
    depth = 0
    for j in range(i, len(body)):
        if body[j] == "{":
            depth += 1
        elif body[j] == "}":
            depth -= 1
            if depth == 0:
                block = body[i + 1:j]
                return set(re.findall(r"readonly\s+(\w+)\??\s*:", block))
    return None


@check("C9", "文档-内容源-契约三方一致性（设计文档/PRD 附录C ↔ 内容源）")
def c9_doc_contract_consistency() -> None:
    if not DESIGN_DOC.is_file():
        skip(f"设计文档不存在：{DESIGN_DOC.relative_to(ROOT).as_posix()}")
    txt = DESIGN_DOC.read_text(encoding="utf-8")
    sections = split_sections(txt)
    used = content_source_fields()

    # ① 现行契约小节声明的字段集 ⊇ 内容源实际使用的字段集
    cur = [(h, b) for h, b in sections if CURRENT_CONTRACT_MARKER in h]
    require(
        len(cur) == 1,
        f"恰有 1 个现行契约小节（含「{CURRENT_CONTRACT_MARKER}」）",
        f"实际 = {len(cur)} 个：{[h[:40] for h, _ in cur]}",
        loc="docs/system_design.md",
    )
    head, body = cur[0]
    for iface, used_fields in used.items():
        declared = parse_iface_fields(body, iface)
        require(
            declared is not None,
            f"现行契约小节声明了 interface {iface}",
            "未找到该 interface 声明",
            loc=f"docs/system_design.md § {head[:50]}",
        )
        missing = sorted(used_fields - declared)
        require(
            not missing,
            f"{iface} 声明字段 ⊇ 内容源实际使用字段",
            f"缺少 = {missing}",
            loc=f"docs/system_design.md § {head[:50]}",
            details=[
                f"内容源实际使用 = {sorted(used_fields)}",
                f"文档声明 = {sorted(declared)}",
                "少声明字段 ⇒ engineer-3 照此实现会 tsc 报错",
            ],
        )

    # ② 含旧契约字段名/类型名的小节必须带作废标记
    for h, b in sections:
        hits = [w for w in LEGACY_FIELDS if re.search(rf"(?<![A-Za-z_]){w}(?![A-Za-z_])", b)]
        hits += [w for w in LEGACY_TYPES if w in b]
        if not hits:
            continue
        # 排除「作废说明本身」—— 明确提到作废/取代/旧草案的段落不算违规
        if any(m in b for m in DEPRECATION_MARKERS):
            continue
        require(
            False,
            "含旧契约字段名的小节必须带作废/取代标记",
            f"小节「{h[:60]}」含旧字段 {sorted(set(hits))} 但无作废标记",
            loc="docs/system_design.md",
            details=[
                "旧契约（阶段一草案）字段：paragraphs / steps / cautions",
                "现行契约只有 items —— engineer-3 若照旧草案实现会 tsc 报错",
                f"加标记方式：小节标题或正文写明「已作废，见 §12.6.3」",
            ],
        )

    # ③ 渲染要求不得引用内容模型未提供的字段
    model_fields = used["GuideBlock"] | used["GuideChapter"]
    render = [(h, b) for h, b in sections if RENDER_SPEC_MARKER in h]
    require(
        len(render) == 1,
        f"恰有 1 个渲染要求小节（含「{RENDER_SPEC_MARKER}」）",
        f"实际 = {len(render)} 个",
        loc="docs/system_design.md",
    )
    rh, rb = render[0]
    # 形如 `type={level}` 的 JSX 表达式绑定 —— 取引号内标识符
    for m in re.finditer(r"=\{(\w+)\}", rb):
        name = m.group(1)
        if name.isdigit():
            continue
        require(
            name in model_fields,
            f"渲染要求引用的字段 ⊆ 内容模型字段（{sorted(model_fields)}）",
            f"渲染行引用了模型未提供的字段 `{name}`",
            loc=f"docs/system_design.md § {rh[:50]}",
            details=[
                "内容模型只有 items（无 level/paragraphs/steps/cautions）",
                "渲染层不猜字段：严重度统一 type=\"warning\"",
            ],
        )

    # ④ **PRD 附录 C 的 C1~C8 行**必须与内容模型口径一致（第三个独立来源）。
    #    为什么加这条：PRD 附录 C 是「校验脚本的权威定义」，而设计文档是「实现的权威定义」
    #    —— 两者都会漂移，且**彼此不会互相发现**（各说各话，文档彼此自洽）。
    #    ⇒ 必须把 PRD 也拉进交叉校验，否则「文档一致地写错」照样能溜过去。
    if not PRD_DOC.is_file():
        skip(f"PRD 不存在（无法校验附录 C 口径）：{PRD_DOC.relative_to(ROOT).as_posix()}")
    prd_txt = PRD_DOC.read_text(encoding="utf-8")
    prd_rows = re.findall(r"^\|\s*\*{0,2}(C[1-9])\*{0,2}\s*\|(.+)$", prd_txt, re.M)
    require(
        len(prd_rows) >= 8,
        "PRD 附录 C 有 C1~C8 共 8 行判定定义",
        f"实际解析到 {len(prd_rows)} 行",
        loc="docs/产品需求_增量V2.0.md 附录 C",
    )
    for cid, row in prd_rows:
        # ④a 附录 C 的判定行不得引用旧契约字段名
        legacy = [w for w in LEGACY_FIELDS
                  if re.search(rf"(?<![A-Za-z_]){w}(?![A-Za-z_])", row)]
        legacy += [w for w in LEGACY_TYPES if w in row]
        require(
            not legacy,
            "PRD 附录 C 判定行不引用旧契约字段名",
            f"{cid} 行含旧字段 {sorted(set(legacy))}",
            loc=f"docs/产品需求_增量V2.0.md 附录 C {cid}",
            details=[
                "旧契约（阶段一草案）字段：paragraphs / steps / cautions",
                "现行契约只有 items —— 附录 C 是脚本的权威定义，写错会让 QA 实现出错的校验",
            ],
        )
    # ④b 附录 C 的 C1 行必须声明「小节 id」校验（脚本 C1 1.2a 的依据）
    c1_row = next((r for cid, r in prd_rows if cid == "C1"), "")
    for kw, desc in (("小节 id", "小节 id 校验"), ("26", "小节 id 恰 26 个"),
                     ("邻接", "成对邻接断言")):
        require(
            kw in c1_row,
            f"PRD 附录 C 的 C1 行含「{desc}」（与脚本 C1 1.2a 一致）",
            f"实际 = {c1_row[:120]}",
            loc="docs/产品需求_增量V2.0.md 附录 C C1",
            details=[
                "脚本 C1 1.2a 已实现：小节 id 正则 + 恰 26 个 + 不跨复用 + 成对邻接",
                "附录 C 与脚本不一致 ⇒ QA 照附录 C 复核会得出与脚本不同的结论",
            ],
        )

    # ⑤ **设计文档的 C1 行**也必须声明全部 4 条小节 id 子判定 —— 与 PRD 附录 C 对齐。
    #    为什么：§12.3.8（唯一权威校验表）与 §12.3.11（实现要点表）都是 QA 可能照抄的地方；
    #    本轮实测发现这两处**只列了 3 条、漏了「成对邻接」**，而 PRD 与脚本都有 4 条
    #    ⇒ 三方不一致。补上此断言防止再漂。
    doc_c1_rows = re.findall(r"\| \*\*C1\*\* \|[^\n]*", txt)
    require(
        len(doc_c1_rows) >= 2,
        "设计文档有 2 处 C1 行（§12.3.8 校验表 + §12.3.11 实现要点表）",
        f"实际 = {len(doc_c1_rows)} 处",
        loc="docs/system_design.md",
    )
    for row in doc_c1_rows:
        for kw, desc in (("小节 id", "小节 id 校验"), ("26", "小节 id 恰 26 个"),
                         ("邻接", "成对邻接断言")):
            require(
                kw in row,
                f"设计文档 C1 行含「{desc}」（与脚本 C1 1.2a、PRD 附录 C 一致）",
                f"实际 = {row[:110]}",
                loc="docs/system_design.md C1 行",
                details=["三方（脚本 / PRD 附录 C / 设计文档）口径必须一致"],
            )

    # ⑥ **版本号单一来源**：脚本里除 `VERIFIER_VERSION` 常量与演进说明外，
    #    不得再出现其他 `vN.M` 字样 —— 防止「脚本体已改、报告落款还是旧版本」这类漂移
    #    （PM 实测发现过：脚本体 v1.2、抬头与落款仍 v1.0）。
    #
    #    豁免规则（PM 核过边界，确认合理）：
    #      · 常量定义行本身（含 `VERIFIER_VERSION = "vN.M"`）；
    #      · 注释行（演进史与举例说明必须保留历史版本号，否则演进史本身写不了）。
    #    ⚠️ 但**不能**用「整行含 VERIFIER_VERSION 就豁免」——
    #       那会漏掉「同一行既引用常量、又手写了一个版本号」的情形
    #       （实测：`f"... {VERIFIER_VERSION} (v1.0)"` 会整行被豁免 ⇒ 硬编码溜过去）。
    #       ⇒ 改为：**该行除常量定义外，不得再出现任何 `vN.M`**。
    self_src = Path(__file__).read_text(encoding="utf-8")
    ver_re = re.compile(r"\bv\d+\.\d+\b")
    const_def_re = re.compile(r'^VERIFIER_VERSION\s*=\s*"v\d+\.\d+"$')
    hardcoded = []
    for i, ln in enumerate(self_src.split("\n"), 1):
        if not ver_re.search(ln):
            continue
        stripped = ln.strip()
        if const_def_re.match(stripped):
            continue          # 常量定义行本身 —— 唯一允许写版本号的地方
        if stripped.startswith("#"):
            continue          # 注释：演进史与举例说明
        # 非豁免行：把「引用常量的那一处」也剔掉后，仍有版本号 ⇒ 硬编码
        rest = ln.replace("VERIFIER_VERSION", "")
        if ver_re.search(rest):
            hardcoded.append((i, stripped))
    require(
        not hardcoded,
        "版本号只有 VERIFIER_VERSION 一处来源（报告抬头/落款均引用它）",
        f"硬编码版本号 = {hardcoded[:5]}",
        loc="tests/verify_guide_content.py",
        details=[
            "守卫的版本号是可追溯凭据：负向自测记录、断言变更历史都挂在版本上",
            "改断言时只改 VERIFIER_VERSION 常量，报告随下次运行自动更新",
            "同一行既引用常量又手写版本号 ⇒ 同样算硬编码（否则会整行被豁免）",
        ],
    )


# --------------------------------------------------------------------------- #
# C10 内容源 ↔ 上游 PRD 附录 E 逐字一致（**单向**：内容源必须同步上游）
# --------------------------------------------------------------------------- #
# PM 裁决（KM-PRD-2026-003 V2.3）：
#   * **常驻**（并入本脚本，与 C1~C9 同级）—— 不接受「一次性脚本」。
#   * **单向**：内容源 ← PRD 附录 E（**上游 → 下游**）。不做双向对称校验 ——
#     双向会放过「两边都错但彼此一致」，而那正是 R1 要防的。
#   * **逐字全量**（步骤 + 注意事项）：不降级为 WARN、不退化为只校验条数。
#     —— WARN 会被忽略；「条数不变 ≠ 内容一致」（D6 的 id 对调就是条数不变）。
#   * 失败信息须指出：**具体小节 + 具体片段 + PRD 行号 + 内容源位置**。
#
# 为什么方向是单向：PRD §12.15 自述为「阶段二落地输入」⇒ 附录 E 是内容源的
# **上游输入**，不是与它并列的「第三份事实」⇒ 正确语义是「内容源必须与上游一致」。
# ⇒ 若有人改了上游而没同步下游，**应当 FAIL**（这正是要拦的漂移信号）。
#
# ★ 解析规则**由实测确定**（不假设）：见下方注释里的实测结论。

# 步骤分隔符 = 「→」且**其后紧跟下一个步骤的编号**。
# 实测：g3-s1 的步骤里含**括号内的 →**（`看排序（最近系统标签置顶→回流序号倒序）`），
#       那个 → **不是**步骤分隔符 ⇒ 不能按 '→' 朴素切分（否则会把 3 步切成 4 步）。
STEP_SEP_RE = re.compile(r"\s*→\s*(?=\d)")

# 注意事项分隔符 = 全角「；」（实测 26/26 行可复现内容源的分项）。
CAUTION_SEP = "；"

# 步骤条目的前导编号（`1 ` / `1` 两种写法都出现过，如 `1「待补录」页签`）。
STEP_NUM_RE = re.compile(r"^\s*\d+\s*")


def prd_normalize(s: str) -> str:
    """两侧统一归一化：剥 markdown 强调符 `**` 与反引号、折叠空白。

    实测：内容源**保留**了 `**`/`` ` ``（如 `**查看会写操作日志**`），PRD 侧同样保留
    ⇒ 归一化必须两边一致，且不能只对一侧做。
    """
    return re.sub(r"\s+", "", re.sub(r"[`*]", "", s)).strip()


def parse_prd_steps(cell: str) -> list[str]:
    """PRD 附录 E 的「步骤（有序）」列 → 步骤条目列表。

    ⚠️ **空格 ⇒ 该格无条目**（返回 []），**不是**「一条空内容」——
    上游把某格清空是「内容被删了」，必须表现为「条目数少了」⇒ 与内容源不符 ⇒ FAIL。
    （若解析成一条空串，条数会变成 1，失败信息还会误导成「差一条」而非「被清空」。）
    """
    if not cell.strip():
        return []
    if not STEP_SEP_RE.search(cell):
        return [cell.strip()]
    out = []
    for seg in STEP_SEP_RE.split(cell):
        s = STEP_NUM_RE.sub("", seg.strip())
        if s:
            out.append(s)
    return out


def parse_prd_cautions(cell: str) -> list[str]:
    """PRD 附录 E 的「注意事项」列 → 注意事项条目列表（空格 ⇒ 无条目，同上）。"""
    if not cell.strip():
        return []
    if CAUTION_SEP not in cell:
        return [cell.strip()]
    return [s.strip() for s in cell.split(CAUTION_SEP) if s.strip()]


def parse_prd_appendix_e() -> dict[str, dict]:
    """解析 PRD §12.15 附录 E 表格 → {sectionId: {line, steps, cautions}}。

    定位靠**表头特征**（「小节 id」+「步骤」+「注意事项」），不写死行号 ——
    上游增删行时行号会漂。
    """
    if not PRD_DOC.is_file():
        skip(f"PRD 不存在：{PRD_DOC.relative_to(ROOT).as_posix()}")
    lines = PRD_DOC.read_text(encoding="utf-8").split("\n")
    # 找表头行 —— 必须按**列位置**判定（不能用「整行包含某词」）：
    # §12.6.1 的「实现口径（块级落法）」行整行也含「小节 id / 步骤 / 注意事项」三个词，
    # 用「整行包含」会误判成附录 E 的表头 ⇒ 必须看各列分别是什么。
    # 附录 E 的列序：章节 | 小节 id | 归属角色 | 步骤（有序） | 注意事项 | 关联页面
    hdr = None
    for i, ln in enumerate(lines):
        if not ln.startswith("|"):
            continue
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        if len(cells) >= 6 and cells[0] == "章节" and "小节 id" in cells[1] \
                and "归属角色" in cells[2] and "步骤" in cells[3] and "注意事项" in cells[4]:
            hdr = i
            break
    if hdr is None:
        skip("PRD 未找到附录 E 表头（应为：章节 | 小节 id | 归属角色 | 步骤 | 注意事项 | 关联页面）")
    out: dict[str, dict] = {}
    for i in range(hdr + 1, len(lines)):
        ln = lines[i]
        if not ln.startswith("|"):
            break
        if set(ln.replace("|", "").replace("-", "").replace(" ", "")) == set():
            continue  # 分隔行
        m = re.match(r"^\|\s*`(g\d+)`\s*\|\s*`(g\d+-s\d+)`\s*\|([^|]*)\|([^|]*)\|([^|]*)\|", ln)
        if not m:
            continue
        sid = m.group(2)
        out[sid] = {
            "line": i + 1,
            "chapter": m.group(1),
            "steps": parse_prd_steps(m.group(4)),
            "cautions": parse_prd_cautions(m.group(5)),
        }
    if not out:
        skip("PRD 附录 E 未解析到任何小节行")
    return out


def content_source_by_section() -> dict[str, dict[str, list[str]]]:
    """内容源按小节 id 归集 → {sectionId: {kind: [items...]}}（真实语义，来自 Node 求值）。"""
    out: dict[str, dict[str, list[str]]] = {}
    for c in load_chapters():
        for b in c.get("blocks") or []:
            if not isinstance(b, dict):
                continue
            sid = b.get("sectionId")
            if not sid:
                continue
            out.setdefault(sid, {})[str(b.get("kind"))] = list(b.get("items") or [])
    return out


@check("C10", "内容源 ↔ 上游 PRD 附录 E 逐字一致（单向：内容源必须同步上游）")
def c10_upstream_fidelity() -> None:
    prd = parse_prd_appendix_e()
    content = content_source_by_section()

    # ① 小节集合必须一致（内容源不得多出/缺少小节）
    only_prd = sorted(set(prd) - set(content))
    only_src = sorted(set(content) - set(prd))
    require(
        not only_prd,
        "内容源覆盖 PRD 附录 E 的全部小节",
        f"内容源缺少 = {only_prd}",
        loc="content blocks[].sectionId",
        details=[f"PRD 附录 E 小节数 = {len(prd)}；内容源小节数 = {len(content)}"],
    )
    require(
        not only_src,
        "内容源不出现 PRD 附录 E 之外的小节",
        f"内容源多出 = {only_src}",
        loc="content blocks[].sectionId",
        details=["内容源小节必须来自上游 PRD 附录 E（上游是唯一事实来源）"],
    )

    # ② 逐小节、逐 kind 逐条比对（步骤 + 注意事项）
    diffs: list[str] = []
    for sid in sorted(prd):
        p = prd[sid]
        c = content.get(sid, {})
        for kind, want in (("how", p["steps"]), ("caution", p["cautions"])):
            got = c.get(kind, [])
            wn = [prd_normalize(x) for x in want]
            gn = [prd_normalize(x) for x in got]
            if wn == gn:
                continue
            loc = f"PRD 附录 E 行{p['line']} · {sid} · {kind}"
            if len(wn) != len(gn):
                # 上游整格被清空 ⇒ 条目数为 0 ⇒ 明确指出「被清空」，避免误读成「差一条」
                tail = "（**上游该格为空** ⇒ 内容被删了）" if not wn else ""
                diffs.append(f"{loc}：条数不同 PRD={len(wn)} 内容源={len(gn)}{tail}")
                if wn and not gn:
                    diffs.append(f"    ↳ PRD 行 {p['line']}：{wn!r}")
                    diffs.append(f"    ↳ 内容源：{gn!r}")
            else:
                for k, (a, b) in enumerate(zip(wn, gn)):
                    if a != b:
                        diffs.append(f"{loc}：第 {k + 1} 条不同")
                        diffs.append(f"    PRD  = {a}")
                        diffs.append(f"    内容源 = {b}")
            # 条目数一致但内容不同的，逐条全列（便于直接改）
            if len(wn) == len(gn):
                for k, (a, b) in enumerate(zip(wn, gn)):
                    if a != b:
                        diffs.append(f"    ↳ PRD 行 {p['line']} 第 {k + 1} 条：{a!r} ⇄ 内容源：{b!r}")
    require(
        not diffs,
        "内容源逐字等于上游 PRD 附录 E（步骤 + 注意事项）",
        f"共 {len(diffs)} 处差异",
        loc="content blocks[].items ↔ docs/产品需求_增量V2.0.md §12.15 附录 E",
        details=diffs[:40] + (["…（更多差异已截断）"] if len(diffs) > 40 else []),
    )


# --------------------------------------------------------------------------- #
# 运行与报告
# --------------------------------------------------------------------------- #
def run_all(only: str | None = None) -> list[Result]:
    results: list[Result] = []
    for cid, title, fn in CHECKS:
        if only and cid != only:
            continue
        try:
            fn()
            results.append(Result(cid, title, "PASS"))
        except CheckFailure as exc:
            results.append(Result(cid, title, "FAIL", exc.expected, exc.actual, exc.loc,
                                  details=exc.details))
        except CheckSkip as exc:
            results.append(Result(cid, title, "SKIP", reason=exc.reason))
        except Exception as exc:  # 验证器自身异常 —— 不冒充 PASS
            results.append(Result(cid, title, "FAIL", "检查正常执行",
                                  f"{type(exc).__name__}: {exc}", loc="(验证器内部)"))
    return results


def render_report(results: list[Result], summary: dict) -> str:
    out: list[str] = []
    out.append("# 操作指南页内容源静态契约验证报告")
    out.append("")
    out.append(f"- 生成时间：{summary['now']}")
    out.append(f"- 验证器：`tests/verify_guide_content.py` {VERIFIER_VERSION}")
    out.append("- 契约来源：PRD KM-PRD-2026-003 / CH-14 V2.3 §12.13 附录 C（C1~C8 定稿表）"
               " + C9（文档 / PRD 附录C / 内容源 三方一致性）"
               " + C10（内容源 ↔ 上游 PRD 附录 E 逐字一致，单向）")
    out.append(f"- 结论：**{'PASS' if summary['fail'] == 0 and summary['skip'] == 0 else 'FAIL'}**"
               f"（PASS={summary['pass']} FAIL={summary['fail']} SKIP={summary['skip']}）")
    out.append("")
    out.append("## 逐项结果")
    out.append("")
    out.append("| # | 检查项 | 结果 | 说明 |")
    out.append("|---|---|:-:|---|")
    for r in results:
        note = ""
        if r.status == "FAIL":
            note = f"期望 {r.expected}；实际 {r.actual}"
        elif r.status == "SKIP":
            note = r.reason
        out.append(f"| {r.cid} | {r.title} | {r.status} | {note} |")
    fails = [r for r in results if r.status == "FAIL"]
    if fails:
        out.append("")
        out.append("## 失败明细")
        for r in fails:
            out.append("")
            out.append(f"### {r.cid} {r.title}")
            out.append(f"- 定位：{r.loc or '(未定位)'}")
            out.append(f"- 期望：{r.expected}")
            out.append(f"- 实际：{r.actual}")
            for d in r.details:
                out.append(f"- {d}")
    out.append("")
    out.append("## SKIP 明细")
    out.append("")
    skips = [r for r in results if r.status == "SKIP"]
    if not skips:
        out.append("无")
    for r in skips:
        out.append(f"- **{r.cid}** {r.title}：{r.reason}")
    if SEMANTIC_HINTS:
        out.append("")
        out.append("## 语义提示（不判 FAIL，供人工核对）")
        out.append("")
        for h in SEMANTIC_HINTS:
            out.append(f"- {h}")
    out.append("")
    return "\n".join(out)


def main() -> int:
    only = None
    write_report = True
    args = sys.argv[1:]
    if "--no-report" in args:
        write_report = False
    if "--only" in args:
        only = args[args.index("--only") + 1]

    results = run_all(only)
    summary = {
        "total": len(results),
        "pass": sum(r.status == "PASS" for r in results),
        "fail": sum(r.status == "FAIL" for r in results),
        "skip": sum(r.status == "SKIP" for r in results),
    }
    summary["now"] = __import__("datetime").datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    out: list[str] = []
    out.append("=" * 78)
    out.append(f"操作指南页（/guide）内容源静态契约验证 {VERIFIER_VERSION} | C1~C10（PRD CH-14 V2.3 定稿表 + 三方一致性 + 上游逐字保真）")
    out.append("=" * 78)
    for r in results:
        mark = {"PASS": "PASS", "FAIL": "FAIL", "SKIP": "SKIP"}[r.status]
        out.append(f"[{mark}] {r.cid} {r.title}")
        if r.status == "FAIL":
            out.append(f"    loc      : {r.loc or '(未定位)'}")
            out.append(f"    expected : {r.expected}")
            out.append(f"    actual   : {r.actual}")
            for d in r.details:
                out.append(f"    note     : {d}")
        elif r.status == "SKIP":
            out.append(f"    reason   : {r.reason}")
    out.append("-" * 78)
    if SEMANTIC_HINTS:
        out.append("语义提示（不判 FAIL）：")
        for h in SEMANTIC_HINTS:
            out.append(f"  - {h}")
    out.append(f"TOTAL={summary['total']} PASS={summary['pass']} "
               f"FAIL={summary['fail']} SKIP={summary['skip']}")
    out.append(f"FINAL ROUTE: {'Engineer' if summary['fail'] else ('QA' if summary['skip'] else 'NoOne')}")
    out.append("=" * 78)
    text = "\n".join(out)
    print(text)

    if write_report:
        REPORT.write_text(render_report(results, summary), encoding="utf-8")
        print(f"report written: {REPORT.relative_to(ROOT).as_posix()}")

    if summary["fail"]:
        return 1
    if summary["skip"]:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
