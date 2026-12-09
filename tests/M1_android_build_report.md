# M1 Android 构建 BugFix 独立回归验证报告

| 项 | 内容 |
|---|---|
| 验证人 | 严过关（QA 工程师，独立回归） |
| 验证对象 | `F:\works\CRM\mobile`（客脉 CRM / KeiMai，纯 Kotlin + Jetpack Compose） |
| 验证范围 | 两处 BugFix：KSP 版本 `2.0.20-1.0.13 → 2.0.20-1.0.24`；新建 `gradle.properties` 三行 |
| 取证原则 | **不采信工程师自检结论、不采信任何既有报告**。全部结论来自本次真实文件读取与真实命令输出 |
| 原始日志 | `tests/gradle_version.log`、`tests/assembleDebug.log`、`tests/assembleDebug_rerun.log`、`tests/negative_useAndroidX.log`、`tests/negative_ksp_old.log`（PowerShell `Tee-Object` 写出，**UTF-16LE** 编码） |
| 可重复脚本 | `tests/verify_android_build.py`（Python 标准库，只读，覆盖第 1~3 项静态检查） |
| 源码/构建配置改动 | **零**。仅在 `tests/` 下新建文件；负向自证在 `%TEMP%` 副本中进行并已清理 |

## 0. 结论速览

- **真实项目 `.\gradlew.bat :app:assembleDebug --console=plain` 是否 BUILD SUCCESSFUL：YES**
- `EXITCODE=0`，`BUILD SUCCESSFUL in 11s`，`37 actionable tasks: 37 up-to-date`
- 为排除「命中缓存/沿用旧产物」的可能，追加 `--rerun-tasks` 强制全量重跑：`EXITCODE=0`，`BUILD SUCCESSFUL in 23s`，`37 actionable tasks: 37 executed`，APK 被重新生成
- **ROUTE: NoOne**
- **T-12 放行建议：建议放行（有条件）** —— 构建工具链已验证可用，但业务代码为空，见第 8、10 节

---

## 1. 环境与取证前置（实测）

```
JAVA_HOME 未持久化: JAVA_HOME_AFTER=[]  /  PATH_HAS_JDK22=False   （新 PowerShell 进程复核）
PATH 无 java: (none on PATH)
JVM-A: F:\MCLDownload\ext\jre-v64-220420\jdk22\bin\java.exe
       -> openjdk version "22" 2024-03-19 / build 22+36-2370        [本次使用]
JVM-B: D:\Program Files\Android\Android Studio\jbr\bin\java.exe
       -> openjdk version "25.0.4" 2026-07-21                        [未使用]
SDK: D:\AndroidApp -> platforms/android-34, android-37.0 ; build-tools/34.0.0, 36.0.0
Gradle 8.9 缓存: C:\Users\Administrator\.gradle\wrapper\dists\gradle-8.9-bin\78qddjpeqn5v6yec3xb8kv9ca\gradle-8.9
```

所有 Gradle 命令均在同一条 PowerShell 命令内以 `$env:JAVA_HOME='F:\MCLDownload\ext\jre-v64-220420\jdk22'` 设置，**未写入用户环境变量**（已复核）。

## 2. 静态契约脚本真实输出（第 1~3 项）

命令：`cd /f/works/CRM && python tests/verify_android_build.py`

```
SUMMARY: total=51  PASS=50  FAIL=0  SKIP=1
SCRIPT_EXITCODE=0
```

关键取证行（脚本原始输出摘录）：

```
[PASS] line 4 is exactly ksp = "2.0.20-1.0.24" :: actual='ksp = "2.0.20-1.0.24"'
[PASS] version 'kotlin' unchanged (2.0.20) / 'agp' (8.5.2) / 'composeBom' (2024.06.00)
[PASS] version 'composeCompiler' (1.5.15) / 'hilt' (2.51.1)
[PASS] no stale ksp 2.0.20-1.0.13 anywhere in version catalog
[PASS] exactly 3 lines :: line_count=3 bytes=103
[PASS] three lines match expected content exactly (in order)
       actual=['android.useAndroidX=true',
               'org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8',
               'kotlin.code.style=official']
[PASS] UTF-8 without BOM :: first_bytes=b'androi'
[PASS] does NOT contain android.enableJetifier (minimal-change principle)
[PASS] gradle-wrapper.properties is 5 lines :: line_count=5 bytes=199
[PASS] line 1 distributionUrl not rewritten
       actual='distributionUrl=https\\://mirrors.cloud.tencent.com/gradle/gradle-8.9-bin.zip'
[PASS] Gradle 8.9 two-segment (NOT 8.9.0)
[PASS] gradlew.bat size 2966 B / gradlew size 8762 B
[PASS] gradle-wrapper.jar is 43504 B :: actual=43504
[PASS] jar entry count >= 30 :: entries=33
[PASS] jar contains org/gradle/wrapper/GradleWrapperMain.class
[PASS] jar CRC integrity (testzip)  /  jar manifest identifies Gradle Wrapper
[PASS] gradlew.bat launches org.gradle.wrapper.GradleWrapperMain
[PASS] gradlew.bat CLASSPATH references gradle\wrapper\gradle-wrapper.jar
```

**禁改文件（第 2 项）**：`F:\works\CRM` **不是 git 仓库**（脚本已断言无 `.git`），因此无法用 `git diff` 取证。替代取证方式 = **mtime 顺序 + SHA256 快照 + 字面内容抽查**：

```
BugFix 参考时间 = 2026-11-15 13:36:23（libs.versions.toml / gradle.properties 的最小 mtime）
[PASS] untouched: mobile build scripts + local.properties (5 files, all mtime < BugFix)
[PASS] untouched: mobile/.idea/* (8 files, all mtime < BugFix)
[PASS] untouched: docs/** (14 files, all mtime < BugFix)
[PASS] untouched: *.sql (12 files, all mtime < BugFix)
[PASS] untouched: docker-compose.yml (1 files, all mtime < BugFix)

SHA256 快照（前 16 位）：
  2026-11-12 19:38:47  487517abce4a3d20  mobile\settings.gradle.kts
  2026-11-12 19:38:47  de4cff46363366ff  mobile\build.gradle.kts
  2026-11-12 19:38:56  37b421db1999e23e  mobile\app\build.gradle.kts
  2026-11-15 11:06:09  8ca899a409f94937  mobile\local.properties
  2026-11-12 19:38:48  491dda123edc9041  mobile\app\proguard-rules.pro
  2026-11-12 19:28:50  6bc0152013938696  docker-compose.yml
```

内容抽查同时通过：`FAIL_ON_PROJECT_REPOS` 保留、`compileSdk/targetSdk/minSdk = 34/34/26` 保留、`JavaVersion.VERSION_17` 与 `jvmTarget = "17"` 保留、`local.properties` 仍为 `sdk.dir=D\:\\AndroidApp`。

**无越界配置（第 3 项）**：

```
[PASS] no C:\Users\Administrator\.gradle\init.gradle / init.gradle.kts / gradle.properties
[PASS] no init.d/*.gradle* scripts :: found=[]
[PASS] no gradle.properties inside mobile/ other than the new root one
[PASS] no allprojects { repositories { ... } } anywhere in project :: hits=[]; scripts_scanned=3
[PASS] repositories {} declared only in settings.gradle.kts
       :: blocks={'app\\build.gradle.kts': 0, 'build.gradle.kts': 0, 'settings.gradle.kts': 2}
[PASS] settings.gradle.kts repositoriesMode is FAIL_ON_PROJECT_REPOS
[PASS] settings.gradle.kts contains no mirror/init repo injection
[SKIP] git diff against pre-BugFix tree :: 非 git 仓库，改用 mtime + SHA256 + 内容抽查
```

**所有构建结束后再次运行脚本（`FINAL_SCRIPT_EXITCODE=0`）**，输出仍为 `total=51 PASS=50 FAIL=0 SKIP=1`，真实项目配置文件 SHA256 与 mtime 未变，证明本轮验证未触碰源码/配置。

---

## 3. 真实运行 1：`gradlew.bat --version`（第 4 项）

命令（`F:\works\CRM\mobile` 下，`JAVA_HOME` 仅该命令作用域）：

```powershell
$env:JAVA_HOME='F:\MCLDownload\ext\jre-v64-220420\jdk22'; $env:PATH="$env:JAVA_HOME\bin;$env:PATH"
.\gradlew.bat --version
```

真实 stdout 关键行：

```
CWD=F:\works\CRM\mobile
JAVA_HOME_IN_SCOPE=F:\MCLDownload\ext\jre-v64-220420\jdk22
------------------------------------------------------------
Gradle 8.9
------------------------------------------------------------
Build time:    2024-07-11 14:37:41 UTC
Kotlin:        1.9.23
Groovy:        3.0.21
Launcher JVM:  22 (Oracle Corporation 22+36-2370)
Daemon JVM:    F:\MCLDownload\ext\jre-v64-220420\jdk22 (no JDK specified, using current Java home)
OS:            Windows 10 10.0 amd64
EXITCODE=0
```

**Gradle 版本 8.9；Launcher JVM 22**（符合 Gradle 8.9 支持范围，未使用 OpenJDK 25 的 JBR）。

---

## 4. 真实运行 2（核心）：`:app:assembleDebug`（第 5、6 项）

### 4.1 规定命令

```powershell
$env:JAVA_HOME='F:\MCLDownload\ext\jre-v64-220420\jdk22'; $env:PATH="$env:JAVA_HOME\bin;$env:PATH"
.\gradlew.bat :app:assembleDebug --console=plain
```

真实 stdout/stderr 关键行（原始输出，控制台折行产生的尾部 `X` 及 PowerShell `NativeCommandError` 包装为 cmd.exe 警告的显示问题，见第 9 节）：

```
BEFORE_APK size=12011868 mtime=2026-11-15T13:37:26.0496192+08:00
Starting a Gradle Daemon, 6 stopped Daemons could not be reused, use --status for details
> Task :app:checkDebugAarMetadata UP-TO-DATE
> Task :app:kspDebugKotlin UP-TO-DATE
> Task :app:compileDebugKotlin NO-SOURCE
> Task :app:compileDebugJavaWithJavac UP-TO-DATE
> Task :app:packageDebug UP-TO-DATE
> Task :app:assembleDebug UP-TO-DATE
BUILD SUCCESSFUL in 11s
37 actionable tasks: 37 up-to-date
EXITCODE=0
WALL_ELAPSED_SEC=12.68
AFTER_APK path=F:\works\CRM\mobile\app\build\outputs\apk\debug\app-debug.apk size=12011868
           mtime=2026-11-15T13:37:26.0496192+08:00
           sha256=221882A2A0E1C1902972B02A1808DA0478BBC2C292CBFE866DFD6F19AD58179F
```

> 本次运行 37 个任务全部 `UP-TO-DATE`，APK 未被重写。为避免「沿用他人产物」的误判，追加了 `--rerun-tasks`（见 4.2）。

### 4.2 加强取证：强制全量重跑

```powershell
.\gradlew.bat :app:assembleDebug --console=plain --rerun-tasks
```

```
> Task :app:generateDebugBuildConfig
> Task :app:checkDebugAarMetadata            <-- 真实执行且通过
> Task :app:kspDebugKotlin                  <-- 真实执行且通过（KSP 插件可用）
> Task :app:compileDebugKotlin NO-SOURCE
> Task :app:dexBuilderDebug
> Task :app:packageDebug
> Task :app:assembleDebug
BUILD SUCCESSFUL in 23s
37 actionable tasks: 37 executed
RERUN_EXITCODE=0
RERUN_WALL_ELAPSED_SEC=24.03
RERUN_APK path=F:\works\CRM\mobile\app\build\outputs\apk\debug\app-debug.apk size=12011868
            mtime=2026-11-15T13:43:25.2922844+08:00
            sha256=221882A2A0E1C1902972B02A1808DA0478BBC2C292CBFE866DFD6F19AD58179F
```

**APK 由本次命令重新生成**（mtime 从 `13:37:26` 变为 `13:43:25`），字节数 `12,011,868`，SHA256 与重跑前一致（构建可复现）。`Get-Item` 绝对路径：

```
F:\works\CRM\mobile\app\build\outputs\apk\debug\app-debug.apk    12011868 B
```

APK 结构自证（Python `zipfile`）：476 个条目，含 `AndroidManifest.xml`、`resources.arsc`、`classes.dex` … `classes5.dex`（5 个 dex），`META-INF/com/android/build/gradle/app-metadata.properties`；`output-metadata.json` 显示 `applicationId=com.keimai.crm`、`versionName=2.1.0`、`minSdkVersionForDexing=26`。

### 4.3 与背景信息的差异（如实记录）

任务书背景称「主理人核实：真实项目 `app/build/outputs/apk/` 下**零 APK**」。本次实测发现**已存在** `app-debug.apk`，mtime `2026-11-15 13:37:26`，晚于 BugFix 文件 mtime `13:36:23`。即：在该次核实之后、我本次验证之前，真实项目已被构建过一次（不采信其为本次成果，也不推测来源）。因此我用 `--rerun-tasks` 让 37 个任务真实执行并重新产出 APK，作为独立结论依据。

### 4.4 边界判定（第 6 项）

`> Task :app:compileDebugKotlin NO-SOURCE` **符合预期，不计为失败**。实测：

```
app/src 文件清单：
  502 B  app/src/main/res/xml/network_security_config.xml
  896 B  app/src/main/AndroidManifest.xml
mobile 下 .kt/.java 源文件数 = 0
```

当前仅 Manifest + 网络安全配置，处于 T-12 之前的骨架阶段。同类 `NO-SOURCE`（`mergeDebugNativeDebugMetadata`、`compileDebugShaders`、`mergeDebugNativeLibs`、`stripDebugDebugSymbols`、`hiltJavaCompileDebug`、`processDebugJavaRes`）同属正常；`checkKotlinGradlePluginConfigurationErrors SKIPPED` 是 Gradle 内部元数据任务，也非失败。**关键的是** `checkDebugAarMetadata` 与 `kspDebugKotlin` 在 `--rerun-tasks` 中真实执行并通过，说明两处 BugFix 的目标任务链路确实被打通，而非被跳过。

---

## 5. 负向自证（第 7 项，均在 `%TEMP%` 副本，真实项目零改动）

副本由 `shutil.copytree` 生成（排除 `.gradle/build/.idea/*.apk`），分别只做一处反向修改；验证后已 `rmtree` 清理。修改前/后对真实项目做了回读确认：`REAL line4 = 'ksp = "2.0.20-1.0.24"'`、`REAL gradle.properties` 仍为三行。

### NEG-1：移除 `android.useAndroidX`（副本 `km_qa_neg1`）

`gradle.properties` 变为仅两行；运行 `.\gradlew.bat :app:checkDebugAarMetadata --console=plain`：

```
> Task :app:checkDebugAarMetadata FAILED
FAILURE: Build failed with an exception.
* What went wrong:
Execution failed for task ':app:checkDebugAarMetadata'.
> Configuration `:app:debugRuntimeClasspath` contains AndroidX dependencies, but the
  `android.useAndroidX` property is not enabled, which may cause runtime issues.
  Set `android.useAndroidX=true` in the `gradle.properties` file and retry.
  The following AndroidX dependencies are detected:
  :app:debugRuntimeClasspath -> androidx.core:core-ktx:1.13.1
  :app:debugRuntimeClasspath -> androidx.compose:compose-bom:2024.06.00 -> ...
  （完整依赖链共数十行，见 tests/negative_useAndroidX.log）
BUILD FAILED in 12s
1 actionable task: 1 executed
NEG1_EXITCODE=1
```

→ 复现 `checkDebugAarMetadata` 阻断，证明 `gradle.properties` 第 1 行是必要修复。

### NEG-2：KSP 回退到 `2.0.20-1.0.13`（副本 `km_qa_neg2`）

`libs.versions.toml` 第 4 行改回旧版；运行 `.\gradlew.bat :app:tasks --console=plain`：

```
FAILURE: Build failed with an exception.
* Where:
Build file 'C:\Users\Administrator\AppData\Local\Temp\km_qa_neg2\build.gradle.kts' line: 2
* What went wrong:
Plugin [id: 'com.google.devtools.ksp', version: '2.0.20-1.0.13', apply: false]
was not found in any of the following sources:
- Gradle Core Plugins (plugin is not in 'org.gradle' namespace)
- Included Builds (No included builds contain this plugin)
- Plugin Repositories (could not resolve plugin artifact
  'com.google.devtools.ksp:com.google.devtools.ksp.gradle.plugin:2.0.20-1.0.13')
  Searched in the following repositories:
    Google
    MavenRepo
    Gradle Central Plugin Repository
BUILD FAILED in 5s
NEG2_EXITCODE=1
```

→ 复现原始构建阻断，证明 KSP 版本修复是必要的。

### NEG-3：三仓库 HTTP 状态 + Maven Central metadata（网络实测，Python `urllib`）

```
maven-central KSP plugin metadata      -> 200
maven-central 2.0.20-1.0.24 pom       -> 200
maven-central 2.0.20-1.0.13 pom       -> HTTP 404
google        2.0.20-1.0.13 pom       -> HTTP 404
plugin-portal 2.0.20-1.0.13 pom       -> HTTP 404

maven-metadata.xml: total_versions=162
2.0.20-series = ['2.0.20-Beta1-1.0.22','2.0.20-Beta2-1.0.23',
                 '2.0.20-RC-1.0.24','2.0.20-RC2-1.0.24',
                 '2.0.20-1.0.24','2.0.20-1.0.25']
contains_2.0.20-1.0.24 = True ; contains_2.0.20-1.0.13 = False
```

→ 旧版本确实 404，且 2.0.20 稳定系列仅有 `1.0.24` / `1.0.25`，选定的 `1.0.24` 存在且可解析。

---

## 6. 计数汇总

| 类别 | 总数 | PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| 静态契约脚本 `verify_android_build.py`（第 1~3 项） | 51 | 50 | 0 | 1 |
| 真实命令运行（`--version`、`assembleDebug`、`assembleDebug --rerun-tasks`） | 3 | 3 | 0 | 0 |
| 负向自证（NEG-1 / NEG-2 / NEG-3，按预期复现即 PASS） | 3 | 3 | 0 | 0 |
| **合计** | **57** | **56** | **0** | **1** |

- 唯一 SKIP：`git diff` 基线比对（非 git 仓库），已改用 mtime 顺序 + SHA256 + 内容抽查，并在第 2 节说明取证方式。
- 失败项明细：**无**。
- 全部规定命令 `EXITCODE=0`；两个负向副本命令 `EXITCODE=1`（预期）。

---

## 7. 智能路由判定

```
ROUTE: NoOne
```

理由：两处 BugFix 的静态契约全部成立；真实项目 `:app:assembleDebug` 及 `--rerun-tasks` 均 `BUILD SUCCESSFUL` / `EXITCODE=0` / 37 任务全执行 / APK 真实产出；禁改文件与越界配置均无异常；三个负向自证均按预期复现原缺陷。未发现源码或配置缺陷，也未发现验证脚本自身缺陷（脚本一次运行通过、最终复跑仍通过）。

---

## 8. 未验证项清单（如实标注，均不在本轮范围）

1. **真机调试**：华为 / 小米 / OPPO / vivo ≥4 机型未覆盖；未做 `adb install` / 冷启动 / 权限弹窗实测。
2. **`READ_CALL_LOG` 采集**：Manifest 中已声明该权限，但运行时申请、通话记录读取与上传逻辑**无 Kotlin 源码**，完全未验证。
3. **UI / 业务代码**：当前 `mobile` 下 `.kt/.java` 源文件数为 0，Compose UI、Hilt 注入、Room DAO、WorkManager、Retrofit 调用均未验证。
4. **KSP 注解处理实际负载**：`kspDebugKotlin` 在无源码情况下执行通过，但 Hilt/Room 注解处理器尚未处理任何真实源码，需首个 Kotlin 源文件落盘后复验。
5. **CI 流水线真实执行**：`.gitlab-ci.yml` 未运行；CI 侧 JDK / SDK / 签名环境变量（`KM_KEYSTORE_*`）未验证。
6. **Docker 侧服务**：`docker-compose.yml`、MySQL、API 服务未启动、未联调。
7. **`assembleRelease` / 企业签名**：`signingConfigs.enterprise` 依赖 CI 注入环境变量，未构建 release 包。
8. **单元/插桩测试**：`testImplementation` 依赖已声明但无测试源码，未执行任何测试用例。
9. **多环境矩阵**：仅 Windows 10 + OpenJDK 22 + Gradle 8.9 单一组合；未测 JDK 17/21、Linux/macOS、其他 Gradle 版本。
10. **AGP/SDK 升级兼容**：`platforms/android-37.0` 与 AGP 8.5 的 SDK XML 版本差异（见第 9 节）未做清理或升级验证。

---

## 9. 非阻断观察项（不影响本次放行判定）

- 每次构建 stderr 出现：
  `Warning: SDK processing. This version only understands SDK XML versions up to 3 but an SDK XML file of version 4 was encountered.` —— 来自同时安装的 `platforms/android-37.0`（AGP 8.5 只认到 XML v3）。构建仍成功，属环境噪音；PowerShell 将 native stderr 合并后显示为 `NativeCommandError`，**不是构建错误**。建议 CI 固定 `platforms/android-34`。
- 控制台输出里 `UP-TO-DATEX` 等尾部 `X`、以及部分 80 列折行，是 PowerShell 宿主处理 `\r` 与宽度折行的显示产物；日志为 UTF-16LE，解析时已按编码处理。
- Gradle 8.9 不支持 OpenJDK 25（Android Studio JBR）。本机无 `JAVA_HOME`、PATH 无 java，**T-12 及 CI 必须显式固定 JDK 17/21/22**，否则开发机直接点 Studio 的 Gradle Sync 可能失败。此项属于环境前置条件，不是源码缺陷，故不触发 `ROUTE: Engineer`。
- `settings.gradle.kts` 未配镜像，三仓库直连可用（本次依赖解析全部成功，含负向副本的仓库检索），与「按设计不配镜像」一致。

---

## 10. T-12 放行建议

**建议放行进入 T-12（Android 端业务开发），但附带以下条件：**

1. 放行的仅是**构建工具链**：Gradle 8.9 Wrapper、AGP 8.5.2、Kotlin 2.0.20、KSP 2.0.20-1.0.24、Compose BOM 2024.06.00、AndroidX 开关，均在真实项目验证可产出 debug APK。
2. 首个 Kotlin/Compose 源文件（尤其带 `@HiltAndroidApp`、`@Database`、`@Dao` 等需 KSP 处理的注解）落盘后，**必须重跑一次 `:app:assembleDebug`**，确认 KSP 注解处理、Compose 编译器与 minSdk 26 desugaring 在真实负载下仍通过。
3. 开发机 / CI 固定 JDK 17 或 22，并在 CI 中固定 `platforms/android-34`，避免 JBR 25 与 SDK XML v4 噪音。
4. 第 8 节列出的真机、`READ_CALL_LOG`、UI/业务、CI、Docker 侧均为**未完成验证**，不得随本次构建成功一并宣称完成；需按 T-12 及后续里程碑单独验收。

**明确回答：真实项目 `:app:assembleDebug` BUILD SUCCESSFUL = YES。**
