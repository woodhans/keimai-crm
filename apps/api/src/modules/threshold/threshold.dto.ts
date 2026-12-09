/**
 * 阈值 HTTP 入参边界：运行时校验复用 shared 的 zod schema，
 * 失败按 shared ERROR_CODE 映射为业务码（越界必须是 42202，不是通用的 42201）。
 */

import {
  assertScopeConsistent,
  ERROR_CODE,
  isValidThresholdSec,
  upsertThresholdSchema,
  type UpsertThresholdRequest,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

export interface UpsertThresholdInput {
  readonly scopeType: UpsertThresholdRequest['scopeType'];
  readonly scopeId: number;
  readonly thresholdSec: number;
  readonly changeReason?: string;
  readonly version: number;
}

export interface ChangeLogQuery {
  readonly scopeType?: string;
  readonly scopeId?: number;
  readonly operatorId?: number;
  readonly limit?: number;
}

/** 解析并校验 PUT 入参；阈值取值越界单独报 42202。 */
export function parseUpsertThreshold(body: unknown): UpsertThresholdInput {
  const parsed = upsertThresholdSchema.safeParse(body);
  if (!parsed.success) {
    const sec = (body as { thresholdSec?: unknown } | null)?.thresholdSec;
    if (typeof sec === 'number' && !isValidThresholdSec(sec)) {
      throw new BizException(ERROR_CODE.THRESHOLD_OUT_OF_RANGE);
    }
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  try {
    assertScopeConsistent(parsed.data);
  } catch {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  return parsed.data;
}

/** 路径参数与请求体组成 CUSTOMER 级写入输入。 */
export function parseCustomerUpsert(customerId: number, body: unknown): UpsertThresholdInput {
  const raw = (body ?? {}) as Record<string, unknown>;
  return parseUpsertThreshold({
    ...raw,
    scopeType: 'CUSTOMER',
    scopeId: customerId,
  });
}

/** 路径参数必须是正整数客户 id。 */
export function parsePositiveId(value: string): number {
  if (!/^\d+$/.test(value)) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  return id;
}
