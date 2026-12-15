# ISSUE-014 复跑 C1~C8 全量校验并回传结果

- **级别**：中（流程/验收）
- **状态**：OPEN
- **发现时间**：2026-12-15（历史待办登记）
- **位置**：`tests/verify_m1.py`、`tests/verify_m1_runtime.py`、`tests/M1_verification_report.md`

## 现象

历史待办 #72「复跑 C1~C8 全量校验并回传结果」尚未完成。`verify_m1.py` 在 Windows 沙箱下受 `tests/node_modules_socketio` 符号链接权限影响（WinError 5），部分静态检查无法真实执行；C 批次结论未形成可归档报告。

## 需求

1. 在不修改冻结迁移链、不放宽校验口径的前提下，复跑 C1~C8。
2. 对 `tests/node_modules_socketio` 权限问题给出明确 BLOCKED 证据或环境侧解决方案，不得伪 PASS。
3. 产出结构化报告，逐项标注 PASS / FAIL / BLOCKED 与命令、退出码、证据。
4. 若因环境限制无法完成，保留 BLOCKED 并说明所需条件。

## 验证方式

1. 报告中 C1~C8 每项都有可复核命令与真实输出。
2. FAIL=0 或每个 FAIL 都有明确归属与修复结论。
3. 报告写入 `tests/` 并在更新记录登记。
