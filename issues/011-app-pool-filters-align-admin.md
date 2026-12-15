# ISSUE-011 APP 公共池筛选条件与 PC 后台对齐

- **级别**：低（一致性）
- **状态**：CLOSED（2026-12-15 / CH-39 核对：APP 三项筛选与 PC 完全同参）
- **发现时间**：2026-12-15（用户提出）
- **位置**：`mobile/app/src/main/kotlin/com/keimai/crm/feature/customers/CustomersScreen.kt`、`apps/admin/src/pages/pool/index.tsx`

## 现象

PC 公共池页有「姓名 / 公司地址 / 所属行业」三个模糊筛选条件。APP 侧 CH-37 已加入同名三个输入框并透传 `keyword / registeredAddress / industry`，但用户侧反馈仍需确认是否与 PC 完全一致。

## 需求

逐项对齐 PC 公共池筛选：

| PC 字段 | APP 字段 | 查询参数 |
|---|---|---|
| 姓名 | 姓名 | `keyword` |
| 公司地址 | 公司地址 | `registeredAddress` |
| 所属行业 | 所属行业 | `industry` |

筛选后分页从第 1 页开始；切换 tab 时保留/清空策略与 PC 保持一致。

## 验证方式

1. 同一组筛选条件分别在北京时间 PC 与 APP 查询，返回总数与客户集合一致。
2. APP 输入筛选后页码重置为 1，翻页条件不丢失。
3. 清空筛选后恢复全量。
