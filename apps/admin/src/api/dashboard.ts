/**
 * B6 看板 REST 封装（GET /dashboard/daily、/dashboard/daily/snapshots）。
 * TODO: DailyMetrics 目前只在后端 dashboard.service.ts，待进入 shared 后改 import type。
 */

import { apiGet } from './client';

export interface DailyMetrics {
  readonly statDate: string;
  readonly scope: { readonly scopeType: 'GLOBAL' | 'DEPT' | 'USER'; readonly scopeId: number };
  readonly m01_new_customers: number;
  readonly m02_valid_calls: number;
  readonly m03_total_calls: number;
  readonly m04_connect_rate: string;
  readonly m05_returned_customers: number;
  readonly m06_biz_tag_new: number;
  readonly m07_sales_ranking: readonly Record<string, unknown>[];
  readonly m08_perf_progress: readonly Record<string, unknown>[];
  readonly m09_pool_total: number;
  readonly m09_pool_returned: number;
  readonly m09_pool_never_assigned: number;
  readonly m10_wechat_passed: number;
  readonly m11_follow_up_rate: string;
  readonly m11_pending_supplement: number;
}

export interface DashboardSnapshot {
  readonly id: number;
  readonly statDate: string;
  readonly scopeType: string;
  readonly scopeId: number;
  readonly metrics: Record<string, unknown>;
  readonly createdAt: string;
}

export interface DashboardQuery {
  readonly date?: string;
  readonly scopeType?: string;
  readonly scopeId?: number;
}

export function getDailyMetrics(query: DashboardQuery = {}): Promise<DailyMetrics> {
  return apiGet<DailyMetrics>('/dashboard/daily', { ...query });
}

export function getDailySnapshots(
  from?: string,
  to?: string,
): Promise<readonly DashboardSnapshot[]> {
  return apiGet<readonly DashboardSnapshot[]>('/dashboard/daily/snapshots', { from, to });
}
