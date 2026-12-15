# ISSUE-006 快照 issuedAt 逐字比对是脆弱契约（端侧时间类型会偶发 40914）

- **级别**：中（契约脆弱 + 静默丢数据）
- **状态**：CLOSED（2026-12-15 采用方案 A：时间戳比较，单测覆盖等价格式）
- **发现时间**：2026-12-09（本地冒烟复现）
- **位置**：`apps/api/src/modules/call/call-report.service.ts:26-33`

## 现象

`snapshotMatches` 用字符串逐字比对签发时刻：

```ts
report.thresholdIssuedAt === token.issuedAt.toISOString()
```

任何把 ISO 串**解析成时间类型再序列化**的客户端都会改写这个串，触发 `40914`：

- 毫秒尾随零被裁掉：`.800` → `.8`、`.000` → 无小数部分；
- 时区写法变化：`Z` ↔ `+00:00`。

本地实测（PowerShell `ConvertFrom-Json` → `ConvertTo-Json` 往返）：

| 令牌 issuedAt | 回传值 | 结果 |
|---|---|---|
| `2026-12-09T08:45:43.867Z` | `.867Z` | 通过 |
| `...43.800Z` | `...43.8Z` | **40914** |

因为只有毫秒末位为 0 时才触发，表现为**偶发**失败（本轮冒烟 34 项里只有「report 10s」失败）。

## 已排除的服务端原因

- `call_token_ledger.issued_at` 是 `DATETIME(3)`，库内值与响应串逐字一致（已用 `docker exec mysql` 对照：响应 `08:45:43.867Z` ↔ 库内 `16:45:43.867`）。
- 令牌签发与上报在同一进程、同一时区配置（`tz=Asia/Shanghai`），无副本读、无缓存。

## 影响

- 端侧若用 `Instant`/`Date` 承载 `issuedAt`，会随机丢上报。
- 更严重的是：Android 端把 `40914` 归为**永久性错误**，队列直接出队不重试（`core/net/ErrorCodes.kt::isPermanent`），等于静默丢绩效数据。

## 修法（两选一，需拍板）

**A. 服务端改为时间戳比较**（推荐）

```ts
new Date(report.thresholdIssuedAt).getTime() === token.issuedAt.getTime()
```

保留逐字语义但不受写法影响；需补一条单测覆盖「`.800Z` 与 `.8Z` 视为一致」。

**B. 保持逐字比对，明确契约**

在 `/calls/token` 响应与 `packages/shared/src/dto/call-report.dto.ts` 注释里写死：
「`issuedAt` / `thresholdIssuedAt` 必须原样字符串回传，禁止解析为时间类型」。
端侧已按此实现（`CallReportFactory` 直接用 Room 里保存的原始串），因此 B 不会影响现有端。

## 端侧现状

Android 端把令牌响应的 `issuedAt` 原样存 `open_call_session.threshold_issued_at`（TEXT），
上报时原样回带，**当前实现不受本问题影响**。

## 验证方式

1. 造两个令牌：毫秒分别为 `.000` 与 `.867`。
2. 分别用「原样串」与「DateTime 往返串」上报。
3. 方案 A：四种组合全部 `code=0`；方案 B：原样串通过、往返串 `40914`（符合预期）。
