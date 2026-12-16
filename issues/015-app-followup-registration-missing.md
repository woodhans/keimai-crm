# ISSUE-015 APP 缺少「有效沟通登记」入口

- **级别**：中（PRD 未落地）
- **状态**：CLOSED（2026-12-16 / CH-40 已补齐）
- **发现时间**：2026-12-16（标签模块设计核对）
- **位置**：`mobile/app/src/main/kotlin/com/keimai/crm/feature/followup/`（原缺失）

## 现象

PRD V2.0 / R-28 定义：有效通话（`is_valid=1`）入账后 APP 应弹出「有效沟通登记」——小结 ≥10 字、意向必填、业务标签 1~5 个。后端 `POST /follow-ups` 与 `GET /tags/dictionary` 早已实现，但 APP 端从未接线，销售无法在手机上为通话打标签。

## 根因澄清

标签挂在**客户**维度（`customer_biz_tag.customer_id`），`source_call_session_id` 字段虽存在但 `attachBizTags()` 永远写 null。「通话 ↔ 标签」的实际链路是：

```
call_session --(call_session_id, 1:1)--> follow_up --(source_follow_up_id)--> customer_biz_tag
```

因此「为这次通话打标签」的正确做法是通过跟进记录，而不是给 call_session 直接加标签字段。

## 修复

- APP 新增 `FollowUpPromptBus`：上报成功后由 Worker 发事件，在线/离线补传都会触发登记屏。
- 新增 `FollowUpRegistrationScreen`：小结 ≥10 字、意向（高/中/低/无）、标签 1~5 个，带值标签强制填 value；重复提交按 40916 提示。
- 通话记录页加「登记跟进」按钮，覆盖关闭弹窗后的补录场景。
- 后端零改动，复用 `GET /tags/dictionary` 与 `POST /follow-ups`。

## 验证方式

1. 有效通话上报成功后自动弹登记屏。
2. 小结不足 10 字 / 不选标签 / 带值标签不填 → 本地拦截。
3. 重复提交 → 40916「本次通话已登记」。
4. 主管/管理员在 PC「沟通 → 跟进」页可看到小结、意向、标签数；客户标签页可看到打上的业务标签。
