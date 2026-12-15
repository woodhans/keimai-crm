# ISSUE-007 通话列表把签名与去重材料一并返回客户端

- **级别**：低（信息暴露）
- **状态**：CLOSED（2026-12-15 `GET /calls` 已改最小字段 DTO 并线上验证）
- **发现时间**：2026-12-09（Android 端对接契约时核对）
- **位置**：`apps/api/src/modules/call/call-report.service.ts::list()`、`apps/api/src/modules/call/call.controller.ts`

## 现象

`GET /api/v1/calls` 直接返回 `call_session` 实体行（未做字段裁剪），响应里包含：

- `checksum`：报文签名值；
- `dedupKey`：去重键（`sha256(salesId|phoneHash|callDateMs|durationSec)` 派生）；
- `phoneHash`：手机号 HMAC 盲索引；
- `deviceId` / `appVersion`：端侧环境信息。

## 影响

- `phoneHash` 是稳定的号码盲索引，客户端拿到后可**跨客户关联同一手机号**，削弱脱敏边界
  （列表与详情里的手机号是脱敏的，但盲索引把等价关系泄露了出去）。
- `checksum` / `dedupKey` 属于签名与幂等材料，对展示没有任何价值，属于不必要外发。
- SALES 视角只含本人记录，但 ADMIN 视角是全量；一旦接口被越权（参见 ISSUE-005），外发面随之扩大。

## 建议修法

列表改用显式 DTO（`CallSessionListItem`），仅保留展示所需字段：
`id / customerId / salesId / direction / dialAt / callDateMs / durationSec / isValid /
thresholdSnapshotSec / thresholdLevel / belongMonth / reasonCode / queueType / dataSource /
confidence / reviewStatus / isCountedPerformance / ownershipValid / reportedAt`。

剔除 `checksum` / `dedupKey` / `phoneHash` / `deviceId`。

端侧不受影响：Android `CallSessionDto` 已按最小字段实现并 `ignoreUnknownKeys`，
服务端裁剪后端侧无需改动。

## 验证方式

1. `GET /api/v1/calls` 断言响应体不含 `checksum` / `dedupKey` / `phoneHash` / `deviceId`。
2. 端侧通话记录页仍正常渲染（字段未减少）。
