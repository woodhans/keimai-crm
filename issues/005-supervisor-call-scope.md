# ISSUE-005 主管可查看非所辖业务员的通话

- **级别**：中
- **状态**：CLOSED（2026-12-15 服务端范围校验已修复并线上验证）
- **发现时间**：2026-12-09（代码核对）
- **位置**：`apps/api/src/modules/call/call.controller.ts:61-86`

## 现象

列表接口的 `scopedQuery()`：

```ts
if (scope === DATA_SCOPE.SUPERVISED && query.salesId === undefined) {
  // SUPERVISOR 未指定 salesId 时返回全部；指定时调用方需在服务层二次校验所辖。
  return query;
}
```

注释已经承认"返回全部"，且"指定时需服务层二次校验"这一步并不存在
——`reports.list(query)` 直接按 `salesId` 查询，没有校验该 salesId 是否为自己下属。

详情接口只拦 SALES：

```ts
if (user.role === ROLE.SALES && row.salesId !== user.id) {
  throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
}
```

SUPERVISOR 传任意 `:id` 都能读到别人的通话详情（含号码盲索引、时长、判定结果）。

## 影响

- 主管可越权查看其他团队业务员的通话明细，属横向数据泄露。
- 与客户模块的数据范围口径不一致（客户侧由 `DataScopeInterceptor` 统一处理），
  容易出现"客户看不到、通话能看到"的绕过路径。

## 修复建议

统一在服务层落地范围，而不是在 controller 里拼：

1. 新增 `resolveSupervisedSalesIds(user)`：`sys_user.supervisor_id = user.id` 的 id 集合
   （与 `DataScopeInterceptor` 的 SUPERVISED 口径保持一致，最好直接复用其查询）。
2. 列表：

```ts
if (user.role === ROLE.SUPERVISOR) {
  const ids = await this.supervisedIds(user.id);
  if (query.salesId !== undefined && !ids.includes(query.salesId)) {
    throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
  }
  query = { ...query, salesIds: query.salesId ? [query.salesId] : ids };
}
```

3. 详情：SALES 校验本人；SUPERVISOR 校验 `row.salesId ∈ 所辖`；ADMIN 放行。
4. 建议顺手给 `CallListQuery` 增加 `salesIds?: number[]`，避免逐个 salesId 查多次。

## 验证方式

准备两个主管 A/B，各带一名业务员；A 登录后：

1. `GET /calls` 只返回 A 所辖业务员的通话。
2. `GET /calls?salesId=<B 的业务员>` → `40302 DATA_SCOPE_FORBIDDEN`。
3. `GET /calls/<B 业务员的通话 id>` → `40302`。
4. ADMIN 同样两个请求应放行，SALES 仍只能看本人。
