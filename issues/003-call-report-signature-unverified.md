# ISSUE-003 通话上报的 checksum / phoneHash 未校验

- **级别**：高（安全）
- **状态**：OPEN
- **发现时间**：2026-12-09（代码核对）
- **位置**：`apps/api/src/modules/call/call-report.service.ts:75`、`:135`

## 现象

`POST /api/v1/calls/report` 的入参包含 `checksum`（64 hex）与 `phoneHash`（64 hex），但服务端：

1. `checksum` 只做 zod 格式校验，然后原样写入 `call_session.checksum`（第 135 行），
   从未用密钥复算比对。
2. `phoneHash` 只与 `call_token` 台账里**客户端自己上传的那个值**比对（第 75 行）：

```ts
if (token.phoneHash !== payload.phoneHash) { throw ... }
```

没有与 `customer.phone_hash`（盲索引）比对。

本地实测：随便构造 64 位 hex 作为 `phoneHash` / `checksum`，只要与 callToken 里的一致，
45 秒通话即可被判定有效并计入绩效。

## 影响

- 报文完整性形同虚设：通话时长、方向、号码、时间等字段可在客户端任意改写后上报。
- 号码一致性未校验：可拿 A 客户的 callToken 上报 B 号码的通话，污染客户触达数据。
- 判定结果直接进入月度绩效结算（`performance_result.payable_amount`），存在刷单风险。

## 根因与修复前置条件

`computeChecksum` 需要 `signNonce + sessionSalt` 派生的会话密钥
（`packages/shared/src/utils/canonical.util.ts:78`），但当前 `GET /auth/nonce`
每次返回随机 nonce、服务端不留存，也没有 sessionSalt 的下发与存储。
**因此不能只加一行 compare，必须先补齐 nonce/salt 的会话上下文**：

1. 登录或 nonce 接口把 `{tokenId, nonce, sessionSalt, issuedAt}` 落到 Redis
   （TTL 与 access token 一致），随 callToken 一起绑定。
2. `issueToken` 时把 nonce/salt 快照写入 `call_token_ledger`。
3. 上报时用 `keyMaterial.derive(SIGNING_KEY_INFO)` + nonce + salt 复算
   `computeChecksum`，与 `payload.checksum` 比对，不一致返回 `40913 CALL_TOKEN_INVALID`。
4. `phoneHash` 额外与 `customer.phone_hash` 比对（同表已存，直接查即可），
   不一致同样返回 `40913`。

## 影响面提醒

Android 端 `apps/mobile` 目前没有业务代码；若修复，需要与真实上报端同步
canonical 字段顺序与 nonce 轮换时机，否则所有上报会被判为非法。

## 验证方式

1. 正常上报（按 canonical 规则算 checksum）→ 200，`is_valid` 按阈值判定。
2. 篡改 `durationSec` 但保留旧 checksum → `40913`。
3. 用 A 客户 token 报 B 号码的 `phoneHash` → `40913`。
4. 请在修复前先补一条单测：`call-report.service.spec.ts` 覆盖上述三种分支。
