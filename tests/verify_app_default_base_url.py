#!/usr/bin/env python3
"""CH-58：防止 APP 默认服务器地址再被写成本地联调地址（10.0.2.2:8443）。

用法：
  python tests/verify_app_default_base_url.py [APK_PATH]
"""
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GRADLE = ROOT / "mobile/app/build.gradle.kts"
SRC = ROOT / "mobile/app/src"
FORBIDDEN = ("10.0.2.2", "crm.keimai.internal")
EXPECTED = "https://www.chlszkj.com"


def check_sources() -> list[str]:
    errors: list[str] = []
    gradle = GRADLE.read_text(encoding="utf-8")
    if "https://www.chlszkj.com/api/v1" not in gradle:
        errors.append("build.gradle.kts 默认地址未指向 https://www.chlszkj.com/api/v1")
    if "val defaultApiBaseUrl" not in gradle:
        errors.append("build.gradle.kts 缺少 defaultApiBaseUrl 单一来源")
    for bad in FORBIDDEN:
        if bad in gradle:
            errors.append(f"build.gradle.kts 仍包含禁用地址 {bad}")
        for p in SRC.rglob("*"):
            if not p.is_file():
                continue
            try:
                text = p.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            if bad in text:
                errors.append(f"{p.relative_to(ROOT)} 包含禁用地址 {bad}")
    return errors


def check_apk(apk: Path) -> list[str]:
    errors: list[str] = []
    with zipfile.ZipFile(apk) as z:
        blob = b"\n".join(z.read(n) for n in z.namelist() if n.endswith(".dex"))
    if EXPECTED.encode() not in blob:
        errors.append(f"{apk.name} DEX 中未发现生产默认地址 {EXPECTED}")
    for bad in FORBIDDEN:
        if bad.encode() in blob:
            errors.append(f"{apk.name} DEX 中仍包含禁用地址 {bad}")
    return errors


def main() -> int:
    errors = check_sources()
    if len(sys.argv) > 1:
        errors.extend(check_apk(Path(sys.argv[1])))
    if errors:
        for e in errors:
            print(f"[FAIL] {e}")
        return 1
    print("[PASS] APP 默认服务器地址 = https://www.chlszkj.com，源码与产物均无本地联调地址")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
