/** GET /logs 查询入参边界。limit 硬上限 200，防全表拉取。 */

import { ERROR_CODE } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

export const LOG_LIMIT_MAX = 200 as const;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface LogQueryInput {
  readonly userId?: number;
  readonly action?: string;
  readonly target?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit: number;
}

/** query string → 强类型；非法值一律 42201，不静默吞掉。 */
export function parseLogQuery(query: {
  userId?: string;
  action?: string;
  target?: string;
  from?: string;
  to?: string;
  limit?: string;
}): LogQueryInput {
  const optionalId = (value: string | undefined): number | undefined => {
    if (value === undefined || value === '') return undefined;
    if (!/^\d+$/.test(value)) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    return id;
  };
  const optionalDate = (value: string | undefined): string | undefined => {
    if (value === undefined || value === '') return undefined;
    if (!DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    return value;
  };
  const rawLimit =
    query.limit === undefined || query.limit === '' ? undefined : Number(query.limit);
  if (rawLimit !== undefined && (!Number.isInteger(rawLimit) || rawLimit <= 0)) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  return {
    userId: optionalId(query.userId),
    action: query.action === undefined || query.action === '' ? undefined : query.action,
    target: query.target === undefined || query.target === '' ? undefined : query.target,
    from: optionalDate(query.from),
    to: optionalDate(query.to),
    limit: Math.min(rawLimit ?? LOG_LIMIT_MAX, LOG_LIMIT_MAX),
  };
}
