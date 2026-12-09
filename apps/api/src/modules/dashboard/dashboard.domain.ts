/**
 * 看板 11 项契约：m01~m11 与 dashboard_daily_snapshot 真实列逐字对应
 * （m09 有 3 列、m11 有 2 列，共 14 列），供逐条对账与静态自检。
 * 零轮询：数据由事件增量 + 每日 00:30 固化产生，前端只做推送接收。
 */

import Decimal from 'decimal.js';

export interface DashboardMetricColumn {
  readonly no: string;
  readonly columns: readonly string[];
}

/** 11 项 -> 14 个真实列，顺序与 DDL 完全一致。 */
export const DASHBOARD_METRIC_COLUMNS: readonly DashboardMetricColumn[] = [
  { no: 'm01', columns: ['m01_new_customers'] },
  { no: 'm02', columns: ['m02_valid_calls'] },
  { no: 'm03', columns: ['m03_total_calls'] },
  { no: 'm04', columns: ['m04_connect_rate'] },
  { no: 'm05', columns: ['m05_returned_customers'] },
  { no: 'm06', columns: ['m06_biz_tag_new'] },
  { no: 'm07', columns: ['m07_sales_ranking'] },
  { no: 'm08', columns: ['m08_perf_progress'] },
  {
    no: 'm09',
    columns: ['m09_pool_total', 'm09_pool_returned', 'm09_pool_never_assigned'],
  },
  { no: 'm10', columns: ['m10_wechat_passed'] },
  { no: 'm11', columns: ['m11_follow_up_rate', 'm11_pending_supplement'] },
] as const;

/** 接通率 = 有效通话 / 总通话，保留 3 位小数，ROUND_HALF_UP。 */
export function connectRate(validCalls: number, totalCalls: number): string {
  if (totalCalls <= 0) return '0.000';
  return new Decimal(validCalls)
    .div(totalCalls)
    .toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
    .toFixed(3);
}

/** 补录率 = 已补录 / 跟进记录总数。 */
export function followUpRate(supplemented: number, total: number): string {
  if (total <= 0) return '0.000';
  return new Decimal(supplemented).div(total).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
}

/** 对账：快照行的每一列都必须存在且可读取，缺任一列即视为对账失败。 */
export function reconcileColumns(row: Record<string, unknown>): readonly string[] {
  const missing: string[] = [];
  for (const metric of DASHBOARD_METRIC_COLUMNS) {
    for (const column of metric.columns) {
      if (!(column in row)) missing.push(`${metric.no}.${column}`);
    }
  }
  return missing;
}

/** 延迟预算：T+1 00:30 固化，实时增量不超过 60s。 */
export const DASHBOARD_LATENCY_BUDGET_SEC = 60 as const;
