# ISSUE-016 APP 呼叫报 42201「提交数据不合法」（显式 null 字段）

- **级别**：高（阻塞全部 APP 拨号）
- **状态**：CLOSED（2026-12-25 / CH-47 已修复并上线 API 2.6.0）
- **发现时间**：2026-12-25
- **位置**：`apps/api/src/modules/call/call.dto.ts`、`mobile/app/src/main/kotlin/com/keimai/crm/data/repo/CallRepository.kt`

## 现象

build9 安装后，客户详情已显示完整手机号，但点击「呼叫客户」仍报「提交数据不合法」（`42201 VALIDATION_FAILED`）。CH-45 的明文全下发与脱敏串容错均未能消除该报错。

## 定位过程（CH-46 诊断）

在 `BizExceptionFilter` 增加 `[BIZ_FAIL]` 入口日志，捕获 APP 原样请求体：

```json
{"customerId":3062,"phone":null,"phoneIndex":1,"appVersion":"2.1.0","deviceId":"4425c1206caeafd5","clientRequestId":"effce8fa-75fc-4658-ba18-eb038f9770e1"}
```

对照实验（主管 xiao_j 对客户 3062）：

| 请求体 | 结果 |
|---|---|
| `phone: null` + `phoneIndex: 1`（APP 原样） | `42201` |
| 删除 `phone` 字段 + `phoneIndex: 1` | `0`，签发 `15377343607` |
| 仅 `phone: null` | `42201` |

## 根因

kotlinx.serialization 全局 `Json { explicitNulls = true }`（为让上报的 `customerId = null` 真实编码出来，后端 `callReportSchema` 对该字段是 `nullable` 但非 `optional`），导致 `CallTokenRequest` 的可空字段 `phone` / `phoneIndex` 被显式序列化成 `"phone": null`。而后端 `callTokenRequestSchema` 对这两个字段是 `z.string().max(32).optional()` / `z.number().int().positive().max(20).optional()`，**只接受 `undefined`、不接受 `null`**，于是在进入业务逻辑前就被 zod 判 42201。与号码是否脱敏无关。

## 修复（双层）

1. **后端兼容（立即生效，无需重装 APK）**：`call.dto.ts` 新增 `stripNullFields()`，在四个 `parse*Request` 做 zod 校验前剥离值为 `null` 的键（保留原始 `body` 供上报签名复核）；新增 2 个回归用例。部署 `keimai/api:2.6.0`。
2. **APP 端根治**：`ApiService.callToken` 改收 `JsonObject`，`CallRepository.issueToken` 用 `buildJsonObject` 只拼非空字段，移除 `CallTokenRequest` data class；全局 `explicitNulls = true` 保持不变，避免影响上报 `customerId=null`。`versionCode=10`。

## 验证

- `call-v23.spec.ts` 14 用例全过（含 `phone=null` 兼容 2 例）。
- 线上端到端：主管身份对客户 3062 发 APP 原样 `phone:null + phoneIndex:1` → `code=0`，返回 `phone=15377343607`；`health 200`。
- 临时诊断日志（`[BIZ_FAIL]` / `[CALL_TOKEN]` / `[CALL_REPORT]`）已从正式镜像移除。
