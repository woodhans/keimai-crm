/**
 * B6 绩效 REST 封装。
 * 注意：validSeconds / valid_seconds 绝不接受客户端值（后端白名单丢弃），
 * 本文件所有请求体均不含该字段。
 * TODO: PerformanceRuleItem / PerformanceResultItem 目前只在后端 entity.ts，待进 shared 后改 import type。
 */

import type { RuleScope, SettleStatus } from '@keimai/shared';
import { apiGet, apiGetNullable, apiPost, apiPut } from './client';
import type { Paginated } from '@keimai/shared';

export interface PerformanceRuleItem {
  readonly id: number;
  readonly month: string;
  readonly scopeType: RuleScope;
  readonly scopeId: number;
  readonly salaryAmount: string;
  readonly dailyTarget: number | null;
  readonly monthlyTarget: number | null;
  readonly validSeconds: number;
  readonly validSecondsSource: string;
  readonly effectiveFrom: string;
  readonly changeReason: string | null;
  readonly version: number;
  readonly immediateRecalc: number;
}

export interface PutRuleBody {
  readonly month: string;
  readonly scopeType: 'GLOBAL' | 'USER';
  readonly scopeId: number;
  readonly salaryAmount: string;
  readonly dailyTarget: number | null;
  readonly monthlyTarget: number | null;
  readonly changeReason?: string;
  readonly immediateRecalc?: boolean;
}

export interface PerformanceResultItem {
  readonly id: number;
  readonly month: string;
  readonly salesId: number;
  readonly version: number;
  readonly isCurrent: number;
  readonly validCalls: number;
  readonly monthlyTarget: number;
  readonly completionRate: string;
  readonly payableAmount: string;
  readonly salaryAmount: string;
  readonly ruleSnapshot: Record<string, unknown>;
  readonly calcDetail: Record<string, unknown> | null;
  readonly status: SettleStatus;
}

export interface ResultQuery {
  readonly month?: string;
  readonly salesId?: number;
  readonly status?: SettleStatus;
  readonly limit?: number;
  /** CH-25 服务端分页参数。 */
  readonly page?: number;
  readonly pageSize?: number;
}

export function listRules(month?: string): Promise<readonly PerformanceRuleItem[]> {
  return apiGet<readonly PerformanceRuleItem[]>('/performance/rules', { month });
}

export function putRule(body: PutRuleBody): Promise<PerformanceRuleItem> {
  return apiPut<PerformanceRuleItem>('/performance/rules', body);
}

export function immediateRecalc(body: {
  month: string;
  salesId: number;
  reason?: string;
}): Promise<PerformanceResultItem> {
  return apiPost<PerformanceResultItem>('/performance/rules/immediate-recalc', body);
}

export function getMyResult(month?: string): Promise<PerformanceResultItem | null> {
  return apiGetNullable<PerformanceResultItem>('/performance/my', { month });
}

export function listResults(query: ResultQuery = {}): Promise<readonly PerformanceResultItem[]> {
  return apiGet<readonly PerformanceResultItem[]>('/performance/results', { ...query });
}

export function confirmResult(id: number): Promise<PerformanceResultItem> {
  return apiPost<PerformanceResultItem>(`/performance/results/${id}/confirm`, {});
}

export function payResult(id: number, voucherNo: string): Promise<PerformanceResultItem> {
  return apiPost<PerformanceResultItem>(`/performance/results/${id}/pay`, { voucherNo });
}

export function newResultVersion(id: number, reason: string): Promise<PerformanceResultItem> {
  return apiPost<PerformanceResultItem>(`/performance/results/${id}/new-version`, { reason });
}

/** CH-25 服务端分页（结算单）。 */
export function listResultsPaged(query: ResultQuery): Promise<Paginated<PerformanceResultItem>> {
  return apiGet<Paginated<PerformanceResultItem>>('/performance/results', { ...query });
}