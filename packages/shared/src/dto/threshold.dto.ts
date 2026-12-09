/**
 * 阈值配置 DTO。threshold_config 是唯一可编辑入口；提交即生效、历史不回溯。
 * Zod 默认 strip 模式会丢弃未知字段（例如试图夹带的只读基线字段）。
 */

import { z } from 'zod';
import {
  THRESHOLD_SCOPE,
  THRESHOLD_SEC_MAX,
  THRESHOLD_SEC_MIN,
  GLOBAL_SCOPE_ID,
} from '../enums/threshold.enum';

export const upsertThresholdSchema = z.object({
  scopeType: z.enum([THRESHOLD_SCOPE.GLOBAL, THRESHOLD_SCOPE.CUSTOMER] as const),
  scopeId: z.number().int().nonnegative().default(GLOBAL_SCOPE_ID),
  thresholdSec: z.number().int().min(THRESHOLD_SEC_MIN).max(THRESHOLD_SEC_MAX),
  changeReason: z.string().max(512).optional(),
  version: z.number().int().positive().default(1),
});

export type UpsertThresholdRequest = z.infer<typeof upsertThresholdSchema>;

export const thresholdEffectiveSchema = z.object({
  customerId: z.number().int().positive().optional(),
});

export type ThresholdEffectiveRequest = z.infer<typeof thresholdEffectiveSchema>;

export interface EffectiveThresholdResponse {
  readonly sec: number;
  readonly level: 'L1' | 'L2' | 'L3';
  readonly configId: number | null;
  readonly effectiveFrom: string;
  readonly readOnlyCache: true;
}

/** GLOBAL 行的 scope_id 恒为 0；CUSTOMER 行必须为正数客户 id。 */
export function assertScopeConsistent(request: UpsertThresholdRequest): void {
  if (request.scopeType === THRESHOLD_SCOPE.GLOBAL && request.scopeId !== GLOBAL_SCOPE_ID) {
    throw new Error('GLOBAL scope must use scopeId 0');
  }
  if (request.scopeType === THRESHOLD_SCOPE.CUSTOMER && request.scopeId <= 0) {
    throw new Error('CUSTOMER scope must use a positive customer id');
  }
}
