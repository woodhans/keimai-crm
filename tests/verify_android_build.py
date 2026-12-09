#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Independent, read-only static contract verification for the KeiMai CRM
Android BugFix round (KSP version + gradle.properties).

Scope: verification items 1-3 of the QA regression brief.
   1. static contract (libs.versions.toml / gradle.properties / wrapper)
   2. protected files not touched (no VCS available -> mtime forensics)
   3. no out-of-scope gradle configuration (no init scripts / no mirrors)

Uses only the Python standard library. Never writes to mobile/ or any build
configuration. Re-runnable: `python tests/verify_android_build.py`.
Exit code 0 = all PASS, 1 = at least one FAIL.
"""
from __future__ import annotations

import hashlib
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOBILE = ROOT / "mobile"
GRADLE_USER_HOME = Path.home() / ".gradle"

VERSIONS_TOML = MOBILE / "gradle" / "libs.versions.toml"
GRADLE_PROPERTIES = MOBILE / "gradle.properties"
WRAPPER_PROPERTIES = MOBILE / "gradle" / "wrapper" / "gradle-wrapper.properties"
WRAPPER_JAR = MOBILE / "gradle" / "wrapper" / "gradle-wrapper.jar"
GRADLEW = MOBILE / "gradlew"
GRADLEW_BAT = MOBILE / "gradlew.bat"
SETTINGS = MOBILE / "settings.gradle.kts"

EXPECTED_VERSIONS = {
    "kotlin": "2.0.20",
    "agp": "8.5.2",
    "ksp": "2.0.20-1.0.24",
    "composeBom": "2024.06.00",
    "composeCompiler": "1.5.15",
    "hilt": "2.51.1",
}
EXPECTED_GRADLE_PROPERTIES_LINES = [
    "android.useAndroidX=true",
    "org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8",
    "kotlin.code.style=official",
]
EXPECTED_DISTRIBUTION_URL = (
    r"distributionUrl=https\://mirrors.cloud.tencent.com/gradle/gradle-8.9-bin.zip"
)

RESULTS: list[tuple[str, bool | None, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((name, bool(ok), detail))
    tag = "PASS" if ok else "FAIL"
    print(f"[{tag}] {name}" + (f" :: {detail}" if detail else ""))


def skip(name: str, why: str) -> None:
    RESULTS.append((name, None, why))
    print(f"[SKIP] {name} :: {why}")


def read_text(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ts(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")


def source_gradle_files() -> list[Path]:
    """Gradle scripts under mobile/, excluding .gradle caches and build dirs."""
    out = []
    for p in MOBILE.rglob("*"):
        if not p.is_file():
            continue
        if not (p.name.endswith(".gradle") or p.name.endswith(".gradle.kts")):
            continue
        rel_parts = set(p.relative_to(MOBILE).parts)
        if rel_parts & {".gradle", "build"}:
            continue
        out.append(p)
    return sorted(out)


def main() -> int:
    print("=" * 78)
    print("KeiMai CRM Android BugFix - independent static contract verification")
    print(f"ROOT   = {ROOT}")
    print(f"MOBILE = {MOBILE}")
    print(f"GRADLE_USER_HOME = {GRADLE_USER_HOME}")
    print("=" * 78)

    # ------------------------------------------------------------------
    # 1. libs.versions.toml
    # ------------------------------------------------------------------
    print("\n--- [1A] libs.versions.toml ---")
    check("libs.versions.toml exists", VERSIONS_TOML.is_file(), str(VERSIONS_TOML))
    vlines = read_text(VERSIONS_TOML).splitlines()
    actual_line4 = vlines[3] if len(vlines) >= 4 else "<missing>"
    check(
        'line 4 is exactly ksp = "2.0.20-1.0.24"',
        len(vlines) >= 4 and vlines[3] == 'ksp = "2.0.20-1.0.24"',
        f"actual={actual_line4!r}",
    )

    versions: dict[str, str] = {}
    in_versions = False
    for line in vlines:
        s = line.strip()
        if s == "[versions]":
            in_versions = True
            continue
        if s.startswith("[") and s.endswith("]"):
            in_versions = False
            continue
        if in_versions and "=" in s and not s.startswith("#"):
            k, v = s.split("=", 1)
            versions[k.strip()] = v.strip().strip('"')
    for key, expected in EXPECTED_VERSIONS.items():
        check(
            f"version '{key}' unchanged ({expected})",
            versions.get(key) == expected,
            f"actual={versions.get(key)!r}",
        )
    check(
        "no stale ksp 2.0.20-1.0.13 anywhere in version catalog",
        "2.0.20-1.0.13" not in read_text(VERSIONS_TOML),
    )
    print(f"       evidence: full [versions] block = {versions}")

    # ------------------------------------------------------------------
    # 2. gradle.properties
    # ------------------------------------------------------------------
    print("\n--- [1B] gradle.properties ---")
    check("gradle.properties exists", GRADLE_PROPERTIES.is_file(), str(GRADLE_PROPERTIES))
    gp_bytes = GRADLE_PROPERTIES.read_bytes()
    check(
        "UTF-8 without BOM",
        not gp_bytes.startswith(b"\xef\xbb\xbf"),
        f"first_bytes={gp_bytes[:6]!r}",
    )
    gp_text = gp_bytes.decode("utf-8")
    gp_lines = gp_text.splitlines()
    check("exactly 3 lines", len(gp_lines) == 3, f"line_count={len(gp_lines)} bytes={len(gp_bytes)}")
    check(
        "three lines match expected content exactly (in order)",
        gp_lines == EXPECTED_GRADLE_PROPERTIES_LINES,
        f"actual={gp_lines!r}",
    )
    check(
        "does NOT contain android.enableJetifier (minimal-change principle)",
        "android.enableJetifier" not in gp_text,
    )
    check("no CRLF line endings", b"\r\n" not in gp_bytes)

    # ------------------------------------------------------------------
    # 3. Gradle wrapper
    # ------------------------------------------------------------------
    print("\n--- [1C] Gradle wrapper ---")
    check("gradle-wrapper.properties exists", WRAPPER_PROPERTIES.is_file())
    wp_bytes = WRAPPER_PROPERTIES.read_bytes()
    wp_lines = wp_bytes.decode("utf-8").splitlines()
    check("gradle-wrapper.properties is 5 lines", len(wp_lines) == 5, f"line_count={len(wp_lines)} bytes={len(wp_bytes)}")
    check(
        "line 1 distributionUrl not rewritten",
        len(wp_lines) >= 1 and wp_lines[0] == EXPECTED_DISTRIBUTION_URL,
        f"actual={wp_lines[0] if wp_lines else '<empty>'!r}",
    )
    check(
        "Gradle 8.9 two-segment (NOT 8.9.0)",
        bool(re.search(r"gradle-8\.9-bin\.zip", wp_lines[0] if wp_lines else ""))
        and "8.9.0" not in (wp_lines[0] if wp_lines else ""),
    )
    check("gradlew.bat size 2966 B", GRADLEW_BAT.is_file() and GRADLEW_BAT.stat().st_size == 2966,
          f"actual={GRADLEW_BAT.stat().st_size if GRADLEW_BAT.exists() else 'missing'}")
    check("gradlew size 8762 B", GRADLEW.is_file() and GRADLEW.stat().st_size == 8762,
          f"actual={GRADLEW.stat().st_size if GRADLEW.exists() else 'missing'}")

    check("gradle-wrapper.jar exists", WRAPPER_JAR.is_file(), str(WRAPPER_JAR))
    jar_size = WRAPPER_JAR.stat().st_size if WRAPPER_JAR.exists() else -1
    check("gradle-wrapper.jar is 43504 B", jar_size == 43504, f"actual={jar_size}")
    if WRAPPER_JAR.is_file():
        with zipfile.ZipFile(WRAPPER_JAR) as zf:
            names = zf.namelist()
            check("jar is a valid zip (opens with zipfile)", True, f"entries={len(names)}")
            check("jar entry count >= 30", len(names) >= 30, f"entries={len(names)}")
            check(
                "jar contains org/gradle/wrapper/GradleWrapperMain.class",
                "org/gradle/wrapper/GradleWrapperMain.class" in names,
            )
            check("jar CRC integrity (testzip)", zf.testzip() is None)
            check(
                "jar manifest identifies Gradle Wrapper",
                "META-INF/MANIFEST.MF" in names
                and b"Gradle Wrapper" in zf.read("META-INF/MANIFEST.MF"),
            )
    bat = read_text(GRADLEW_BAT)
    check("gradlew.bat launches org.gradle.wrapper.GradleWrapperMain",
          "org.gradle.wrapper.GradleWrapperMain" in bat)
    check("gradlew.bat CLASSPATH references gradle\\wrapper\\gradle-wrapper.jar",
          r"gradle\wrapper\gradle-wrapper.jar" in bat)
    check("wrapper jar present in same gradle/wrapper dir as gradlew.bat",
          WRAPPER_JAR.is_file() and WRAPPER_JAR.parent == MOBILE / "gradle" / "wrapper")

    # ------------------------------------------------------------------
    # 4. Protected files not touched (no VCS -> mtime forensics)
    # ------------------------------------------------------------------
    print("\n--- [2] Protected files not touched ---")
    check("F:\\works\\CRM is NOT a git repository (no git diff baseline available)",
          not (ROOT / ".git").exists() and not (MOBILE / ".git").exists(),
          "forensic method = mtime ordering vs BugFix timestamp + SHA256 snapshot")
    bugfix_ts = min(p.stat().st_mtime for p in (VERSIONS_TOML, GRADLE_PROPERTIES))
    print(f"       evidence: BugFix reference mtime = {datetime.fromtimestamp(bugfix_ts)} "
          f"(min of libs.versions.toml / gradle.properties)")

    groups: dict[str, list[Path]] = {
        "mobile build scripts + local.properties": [
            SETTINGS,
            MOBILE / "build.gradle.kts",
            MOBILE / "app" / "build.gradle.kts",
            MOBILE / "local.properties",
            MOBILE / "app" / "proguard-rules.pro",
        ],
        "mobile/.idea/*": sorted(p for p in (MOBILE / ".idea").rglob("*") if p.is_file()),
        "docs/**": sorted(p for p in (ROOT / "docs").rglob("*") if p.is_file()),
        "*.sql": sorted(p for p in ROOT.rglob("*.sql") if p.is_file()),
        "docker-compose.yml": [ROOT / "docker-compose.yml"],
    }
    # QA v2.2（第 2 轮 ROUTE: QA 自修）：mtime 取证检查以 Android BugFix
    # （13:36:23）为参照，原意是证明 #4/#5 未越界触碰 docs / SQL / compose。
    # 第 2 轮时 #11 已获主理人授权修改 docker-compose.yml 并新增
    # deploy/mysql/init/01_keimai_migrations.sql（见 tests/M1_fix_evidence.md §1.1），
    # 二者 mtime 必然 >= BugFix 参照，属「后续已授权任务」而非 Android BugFix 越界。
    # 此处只对这两个路径做显式白名单；mobile/** 与 docs/** 的原始保护断言一字未放宽。
    POST_BUGFIX_AUTHORIZED = {
        "docker-compose.yml",
        "deploy/mysql/init/01_keimai_migrations.sql",
    }
    for label, paths in groups.items():
        existing = [p for p in paths if p.exists()]
        newer = [p.relative_to(ROOT).as_posix() for p in existing
                 if p.stat().st_mtime >= bugfix_ts - 1]
        late = [r for r in newer if r not in POST_BUGFIX_AUTHORIZED]
        authorized_seen = [r for r in newer if r in POST_BUGFIX_AUTHORIZED]
        check(
            f"untouched: {label} ({len(existing)} files, all mtime < BugFix)",
            bool(existing) and not late,
            f"newer_or_equal(未授权)={late}, 已授权后续变更={authorized_seen}",
        )
    print("       evidence: SHA256 snapshot of core protected files")
    for p in groups["mobile build scripts + local.properties"] + [ROOT / "docker-compose.yml"]:
        if p.exists():
            print(f"         {ts(p)}  {sha256(p)[:16]}  {p.relative_to(ROOT)}")

    s = read_text(SETTINGS)
    check("settings.gradle.kts keeps RepositoriesMode.FAIL_ON_PROJECT_REPOS",
          "RepositoriesMode.FAIL_ON_PROJECT_REPOS" in s)
    app_gradle = read_text(MOBILE / "app" / "build.gradle.kts")
    check("app/build.gradle.kts keeps baseline compileSdk/targetSdk/minSdk 34/34/26",
          all(x in app_gradle for x in ("compileSdk = 34", "targetSdk = 34", "minSdk = 26")))
    check("app/build.gradle.kts keeps JavaVersion.VERSION_17 / jvmTarget 17",
          "JavaVersion.VERSION_17" in app_gradle and 'jvmTarget = "17"' in app_gradle)
    lp = read_text(MOBILE / "local.properties")
    check("local.properties still points SDK to D:\\\\AndroidApp",
          "sdk.dir" in lp and "AndroidApp" in lp, f"sdk_line={lp.strip().splitlines()[-1]!r}")

    skip("git diff against pre-BugFix tree",
         "F:\\works\\CRM is not a git repository; used mtime ordering + SHA256 snapshots "
         "+ literal content spot-checks instead (no commit hash / diff available)")

    # ------------------------------------------------------------------
    # 5. No out-of-scope configuration
    # ------------------------------------------------------------------
    print("\n--- [3] No out-of-scope gradle configuration ---")
    for name in ("init.gradle", "init.gradle.kts", "gradle.properties"):
        p = GRADLE_USER_HOME / name
        check(f"no {GRADLE_USER_HOME / name}", not p.exists())
    init_d = GRADLE_USER_HOME / "init.d"
    init_scripts = sorted(p.name for p in init_d.glob("*.gradle*")) if init_d.is_dir() else []
    check("no init.d/*.gradle* scripts", not init_scripts, f"found={init_scripts}")
    check("no gradle.properties inside mobile/ other than the new root one",
          [str(p.relative_to(MOBILE)) for p in MOBILE.rglob("gradle.properties")
           if ".gradle" not in p.relative_to(MOBILE).parts and "build" not in p.relative_to(MOBILE).parts]
          == ["gradle.properties"])

    gradle_scripts = source_gradle_files()
    allprojects_hits = [
        str(p.relative_to(MOBILE)) for p in gradle_scripts
        if re.search(r"allprojects\s*\{", read_text(p))
    ]
    check("no allprojects { repositories { ... } } anywhere in project",
          not allprojects_hits, f"hits={allprojects_hits}; scripts_scanned={len(gradle_scripts)}")
    repo_blocks = {
        str(p.relative_to(MOBILE)): len(re.findall(r"repositories\s*\{", read_text(p)))
        for p in gradle_scripts
    }
    check("repositories {} declared only in settings.gradle.kts",
          all(k == "settings.gradle.kts" or v == 0 for k, v in repo_blocks.items()),
          f"blocks={repo_blocks}")
    check("settings.gradle.kts repositoriesMode is FAIL_ON_PROJECT_REPOS",
          "repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)" in s)
    check("settings.gradle.kts contains no mirror/init repo injection",
          all(host not in s for host in ("mirrors.cloud.tencent.com", "maven.aliyun.com", "jcenter()")))

    # ------------------------------------------------------------------
    # Summary
    # ------------------------------------------------------------------
    passed = sum(1 for _, ok, _ in RESULTS if ok is True)
    failed = sum(1 for _, ok, _ in RESULTS if ok is False)
    skipped = sum(1 for _, ok, _ in RESULTS if ok is None)
    print("\n" + "=" * 78)
    print(f"SUMMARY: total={len(RESULTS)}  PASS={passed}  FAIL={failed}  SKIP={skipped}")
    if failed:
        print("FAILED CHECKS:")
        for name, ok, detail in RESULTS:
            if ok is False:
                print(f"  - {name} :: {detail}")
    print("=" * 78)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
