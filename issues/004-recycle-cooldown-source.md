# ISSUE-004 回收后 24h 冷却记在操作人而非原归属业务员

- **级别**：低
- **状态**：OPEN
- **发现时间**：2026-12-09（代码核对）
- **位置**：`apps/api/src/modules/customer/customer.service.ts:302`、`:312`

## 现象

`recycle()` 更新客户时写：

```ts
lastReturnFromSalesId: operatorId,   // 第 302 行
```

事件载荷同样使用操作人：

```ts
{ customerId: id, fromSalesId: operatorId, ... }   // 第 312 行
```

而抢领时的冷却判断是：

```ts
if (row.lastReturnFromSalesId === me && cooldownUntil !== null && Date.now() < cooldownUntil)
```

（第 207 行，`me` 为当前抢领人）。

## 影响

- ADMIN / SUPERVISOR 回收客户后，`last_return_from_sales_id` 被记成管理员 id，
  **原归属业务员不会进入 24h 冷却**，可以立刻重新抢回同一个客户，
  回收的"惩罚 + 冷却"语义失效。
- 事件消费者（看板、日志、后续审计）看到的 `fromSalesId` 也是管理员，
  归因错误。

## 修复建议

回收前先取当前归属与版本，用归属人写冷却与事件，操作人单独保留：

```ts
const row = await this.customers.findOne({ where: { id } });
if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
const previousOwnerId = row.ownerId;   // 可能为 null（公海客户）

// update ... set lastReturnFromSalesId: previousOwnerId
// publish ... { fromSalesId: previousOwnerId, operatorId }
```

并发安全：现有 `andWhere('version = :version')` 乐观锁保留即可；
若 `previousOwnerId` 为 null（本来就在公海），冷却字段可写 null，
不要写操作人。

同时建议把 `customer_ownership_log`（README §5 提到 B2 要接入）
作为冷却与归因的权威来源，避免单字段承载多种语义。

## 验证方式

1. ADMIN 回收一个属于 sales1 的客户（version 正确）。
2. 查 `sys_customer.last_return_from_sales_id`，应为 102 而不是管理员 id。
3. sales1 立即抢领同一客户 → 返回 `40911 CLAIM_COOLDOWN_ACTIVE`。
4. 24h 后（或手工改 `last_returned_at`）再抢 → 成功。
