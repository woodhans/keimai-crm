/** 绩效 HTTP 入参：valid_seconds 永远不接受客户端值（三重只读第 1 层）。 */

import { ERROR_CODE, SETTLE_STATUS, type SettleStatus } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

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

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** zod 风格白名单：未知字段（含 validSeconds / valid_seconds）一律丢弃。 */
export function parsePutRule(body: unknown): PutRuleBody {
  const raw = (body ?? {}) as Record<string, unknown>;
  if (typeof raw.month !== 'string' || !MONTH_PATTERN.test(raw.month)) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  if (raw.scopeType !== 'GLOBAL' && raw.scopeType !== 'USER') {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  const scopeId = raw.scopeId === undefined ? 0 : Number(raw.scopeId);
  if (!Number.isSafeInteger(scopeId) || scopeId < 0) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  if (typeof raw.salaryAmount !== 'string') {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  const nullableInt = (value: unknown): number | null => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0)
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    return parsed;
  };
  return {
    month: raw.month,
    scopeType: raw.scopeType,
    scopeId,
    salaryAmount: raw.salaryAmount,
    dailyTarget: nullableInt(raw.dailyTarget),
    monthlyTarget: nullableInt(raw.monthlyTarget),
    changeReason: typeof raw.changeReason === 'string' ? raw.changeReason : undefined,
    immediateRecalc: raw.immediateRecalc === true,
  };
}

/** 状态流转目标必须是已声明的三个状态之一；合法性由 assertSettleTransition 判。 */
export function parseSettleStatus(value: string): SettleStatus {
  if (!Object.values(SETTLE_STATUS).includes(value as SettleStatus)) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  return value as SettleStatus;
}

export interface ResultListQuery {
  readonly month?: string;
  readonly salesId?: number;
  readonly status?: SettleStatus;
  readonly limit?: number;
}
