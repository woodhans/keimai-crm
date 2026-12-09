/** 看板对账单测：11 项 -> 14 个真实列逐条命中、接通率/补录率、零轮询契约。 */

import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_METRIC_COLUMNS,
  connectRate,
  followUpRate,
  reconcileColumns,
} from './dashboard.domain';

const EXPECTED_COLUMNS = [
  'm01_new_customers',
  'm02_valid_calls',
  'm03_total_calls',
  'm04_connect_rate',
  'm05_returned_customers',
  'm06_biz_tag_new',
  'm07_sales_ranking',
  'm08_perf_progress',
  'm09_pool_total',
  'm09_pool_returned',
  'm09_pool_never_assigned',
  'm10_wechat_passed',
  'm11_follow_up_rate',
  'm11_pending_supplement',
];

describe('11 项指标逐条对账', () => {
  it('恰好 11 项、14 个真实列，无重复无遗漏', () => {
    const columns = DASHBOARD_METRIC_COLUMNS.flatMap((m) => [...m.columns]);
    expect(DASHBOARD_METRIC_COLUMNS).toHaveLength(11);
    expect(columns).toHaveLength(14);
    expect([...columns].sort()).toEqual([...EXPECTED_COLUMNS].sort());
    expect(new Set(columns).size).toBe(14);
  });

  it('快照行 14 列齐全 → 对账零缺失', () => {
    const row = Object.fromEntries(EXPECTED_COLUMNS.map((c) => [c, 0]));
    expect(reconcileColumns(row)).toEqual([]);
  });

  it('缺任一列（如 m09_pool_never_assigned）→ 对账 FAIL 并指出列号', () => {
    const row = Object.fromEntries(EXPECTED_COLUMNS.map((c) => [c, 0]));
    delete row.m09_pool_never_assigned;
    expect(reconcileColumns(row)).toEqual(['m09.m09_pool_never_assigned']);
  });
});

describe('比率口径', () => {
  it('接通率 2/3 → 0.667（三位小数 ROUND_HALF_UP）', () => {
    expect(connectRate(2, 3)).toBe('0.667');
  });

  it('零分母 → 0.000，不产生 NaN/Infinity', () => {
    expect(connectRate(0, 0)).toBe('0.000');
    expect(followUpRate(0, 0)).toBe('0.000');
  });

  it('补录率 9/10 → 0.900', () => {
    expect(followUpRate(9, 10)).toBe('0.900');
  });
});
