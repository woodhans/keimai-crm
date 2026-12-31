# 019 · 超过 30 秒通话仍被判无效（CH-65）

- **状态**：**CLOSED**（2026-12-31 / CH-65）
- **级别**：高（业务核心）
- **现场证据**：生产 `call_session` 中业务员 `chen_cy`(4) 拨打公共池客户（`owner_id=NULL`）的 56 秒、71 秒、35 秒通话全部 `reason_code=OWNERSHIP_INVALID / is_valid=0`；对应客户 `owner_id` 均为 NULL。

## 根因
`CallReportService.report()` 计算 `ownershipValid = customer.ownerId === salesId`，`judgeCall()` 把它作为第一道门槛，导致**公共池客户（owner_id 为空）无论通话多久一律无效**，与「超过 30 秒即有效通话」口径冲突。

## 修复
- `apps/api/src/modules/call/call-judge.domain.ts`：移除 `ownershipValid` 对 `isValid / isCountedPerformance` 的拦截，有效判定只由「非排除队列 + 非 MISSED + 时长 >= 签发阈值快照」决定；`ownership_valid` 仍落库供审计。
- 数据回填：历史 34 条 `reason_code=OWNERSHIP_INVALID AND duration_sec >= threshold_snapshot_sec AND direction='OUTGOING'` 按置信度回填为有效（MEDIUM/HIGH 计绩效，LOW 标 `LOW_CONFIDENCE` 不计绩效）。
- 回归单测：`call-judge.spec.ts` 更新归属断言并新增公共池 56 秒有效用例。

## 验证
部署 `keimai/api:2.16.3`；线上手动拨号公共池客户 16871、上报 56 秒 → `isValid=true / isCountedPerformance=1 / reasonCode=null / ownershipValid=0`，测试数据已清理。API 246 单测全绿。
