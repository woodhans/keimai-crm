/**
 * 结算领域纯函数（无 Nest / DB 依赖）。
 *
 * 硬约束（B3 冻结契约）：绩效结算**只读** call_session 已固化的
 * is_valid / is_counted_performance / belong_month，**绝不反查当前 threshold_config**。
 *
 * M_eff 优先级：USER 显式月目标 > USER 日目标 x 22 > GLOBAL 月目标。
 * 精度：未截断原值保存 DECIMAL(20,10)，最后一步 ROUND_HALF_UP(2)，封顶工资。
 */

import {
  ERROR_CODE,
  MONTHLY_TARGET_PRIORITY,
  PERFORMANCE_DEFAULTS,
  WORKDAYS_PER_MONTH,
  canTransition,
  computeSettlement,
  isSettlementImmutable,
  type MonthlyTargetSource,
  type SettleStatus,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

export interface MonthlyTargetInput {
  readonly userMonthlyTarget: number | null;
  readonly userDailyTarget: number | null;
  readonly globalMonthlyTarget: number;
}

export interface MonthlyTargetResolution {
  readonly target: number;
  readonly source: MonthlyTargetSource;
  readonly dailyTargetSnapshot: number | null;
  readonly globalMonthlyTarget: number;
}

function isPositiveInt(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** M_eff 唯一实现：USER 显式月 > USER 日 x 22 > GLOBAL 月。 */
export function resolveMonthlyTarget(input: MonthlyTargetInput): MonthlyTargetResolution {
  if (isPositiveInt(input.userMonthlyTarget)) {
    return {
      target: input.userMonthlyTarget,
      source: MONTHLY_TARGET_PRIORITY[0],
      dailyTargetSnapshot: input.userDailyTarget,
      globalMonthlyTarget: input.globalMonthlyTarget,
    };
  }
  if (isPositiveInt(input.userDailyTarget)) {
    return {
      target: input.userDailyTarget * WORKDAYS_PER_MONTH,
      source: MONTHLY_TARGET_PRIORITY[1],
      dailyTargetSnapshot: input.userDailyTarget,
      globalMonthlyTarget: input.globalMonthlyTarget,
    };
  }
  return {
    target: input.globalMonthlyTarget,
    source: MONTHLY_TARGET_PRIORITY[2],
    dailyTargetSnapshot: input.userDailyTarget,
    globalMonthlyTarget: input.globalMonthlyTarget,
  };
}

export interface SettleInput {
  /** 已固化的 is_valid=1 AND is_counted_performance=1 行数，不再判重、不再读阈值。 */
  readonly validCalls: number;
  readonly resolution: MonthlyTargetResolution;
  readonly salaryAmount: string;
  readonly ruleScopeSnapshot: string;
}

export interface SettleOutcome {
  readonly monthlyTarget: number;
  readonly completionRate: string;
  readonly payableAmount: string;
  readonly salaryAmount: string;
  readonly capped: boolean;
  readonly ruleSnapshot: Record<string, unknown>;
  readonly calcDetail: Record<string, unknown>;
}

/** 结算：直接委托 shared 的 computeSettlement，不重复实现精度逻辑。 */
export function settleForMonth(input: SettleInput): SettleOutcome {
  const result = computeSettlement({
    validCalls: input.validCalls,
    monthlyTarget: input.resolution.target,
    salaryAmount: input.salaryAmount,
  });
  return {
    monthlyTarget: input.resolution.target,
    completionRate: result.completionRateStored,
    payableAmount: result.payableAmount,
    salaryAmount: input.salaryAmount,
    capped: result.capped,
    ruleSnapshot: {
      salaryAmount: input.salaryAmount,
      monthlyTarget: input.resolution.target,
      monthlyTargetSource: input.resolution.source,
      dailyTargetSnapshot: input.resolution.dailyTargetSnapshot,
      globalMonthlyTarget: input.resolution.globalMonthlyTarget,
      ruleScopeSnapshot: input.ruleScopeSnapshot,
      settleMode: 'LINEAR',
    },
    calcDetail: {
      validCalls: input.validCalls,
      completionRateRaw: result.completionRateRaw,
      completionRateDisplay: result.completionRateDisplay,
      capped: result.capped,
      /** 判定输入来自 B3 固化列；此处只记录口径，不做重算。 */
      source: 'CALL_SESSION_IMMUTABLE_FLAGS',
    },
  };
}

/** DRAFT -> CONFIRMED -> PAID 单向；非法回退一律 40915。 */
export function assertSettleTransition(from: SettleStatus, to: SettleStatus): void {
  if (!canTransition(from, to)) {
    throw new BizException(ERROR_CODE.SETTLEMENT_IRREVERSIBLE);
  }
}

/** CONFIRMED / PAID 永不重算；new-version 只复制数值，不改历史行金额。 */
export function assertRecalcAllowed(status: SettleStatus): void {
  if (isSettlementImmutable(status)) {
    throw new BizException(ERROR_CODE.SETTLEMENT_IRREVERSIBLE);
  }
}

/**
 * valid_seconds 三重只读的第 2 层（第 1 层 DTO strip，第 3 层 DB 触发器）。
 * 传入任何非基线值都拒绝 42208。
 */
export function assertValidSecondsReadonly(
  incoming: number | null | undefined,
  baseline: number,
): number {
  if (incoming === undefined || incoming === null) return baseline;
  if (incoming !== baseline) {
    throw new BizException(ERROR_CODE.READ_ONLY_BASELINE_EDIT);
  }
  return baseline;
}

/** 月目标与工资金额的基本范围校验。 */
export function assertTargets(monthly: number | null, daily: number | null, salary: string): void {
  if (monthly !== null && (!Number.isInteger(monthly) || monthly <= 0)) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  if (daily !== null && (!Number.isInteger(daily) || daily <= 0)) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
  const parsed = Number(salary);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  }
}

/** 默认 GLOBAL 目标来自 shared 单一来源，禁止硬编码。 */
export const DEFAULT_GLOBAL_MONTHLY_TARGET = PERFORMANCE_DEFAULTS.GLOBAL_MONTHLY_TARGET;
