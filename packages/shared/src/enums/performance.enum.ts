/**
 * 绩效规则 / 结算枚举（含 R-A 的 USER 作用域）。
 *
 * 生效月目标优先级：USER 显式月目标 > USER 日目标 x 22 > GLOBAL 月目标。
 * 结算基准恒为当月生效月目标（M_eff）；日目标不直接参与结算公式，
 * 仅在配置期通过 x 22 推导 M_eff，并在过程期用于业绩卡、看板与 18:00 提醒。
 * 月中修改默认次月 1 日生效；已 CONFIRMED / PAID 的结算单永不重算。
 */

export const RULE_SCOPE = {
  GLOBAL: 'GLOBAL',
  /** 本迭代不启用，字段保留作演进。 */
  DEPT: 'DEPT',
  USER: 'USER',
} as const;
export type RuleScope = (typeof RULE_SCOPE)[keyof typeof RULE_SCOPE];

/** 本迭代允许写入的绩效作用域。 */
export const ENABLED_RULE_SCOPES: readonly RuleScope[] = [
  RULE_SCOPE.GLOBAL,
  RULE_SCOPE.USER,
] as const;

/** 每月有效工作日固定为 22，不随大小月、节假日、请假浮动。 */
export const WORKDAYS_PER_MONTH = 22 as const;

/** 生效月目标取值优先级（从高到低）。 */
export const MONTHLY_TARGET_PRIORITY = [
  'USER_EXPLICIT_MONTHLY',
  'USER_DAILY_TIMES_WORKDAYS',
  'GLOBAL_MONTHLY',
] as const;
export type MonthlyTargetSource = (typeof MONTHLY_TARGET_PRIORITY)[number];

export const SETTLE_MODE = {
  LINEAR: 'LINEAR',
  /** 本迭代不启用。 */
  THRESHOLD: 'THRESHOLD',
  /** 本迭代不启用。 */
  TIER: 'TIER',
} as const;
export type SettleMode = (typeof SETTLE_MODE)[keyof typeof SETTLE_MODE];

/** DRAFT -> CONFIRMED -> PAID 单向，禁止逆向回退。 */
export const SETTLE_STATUS = {
  DRAFT: 'DRAFT',
  CONFIRMED: 'CONFIRMED',
  PAID: 'PAID',
} as const;
export type SettleStatus = (typeof SETTLE_STATUS)[keyof typeof SETTLE_STATUS];

export const ALLOWED_SETTLE_TRANSITIONS: Readonly<Record<SettleStatus, readonly SettleStatus[]>> = {
  DRAFT: [SETTLE_STATUS.CONFIRMED],
  CONFIRMED: [SETTLE_STATUS.PAID],
  PAID: [],
} as const;

/** 永不重算的状态（R-A / R-C）。 */
export const IMMUTABLE_SETTLE_STATUSES: readonly SettleStatus[] = [
  SETTLE_STATUS.CONFIRMED,
  SETTLE_STATUS.PAID,
] as const;

export const ADJUSTMENT_TYPE = {
  LATE_REPORT: 'LATE_REPORT',
  REVIEW_PASSED_LATE: 'REVIEW_PASSED_LATE',
  DISPUTE: 'DISPUTE',
} as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPE)[keyof typeof ADJUSTMENT_TYPE];

export const RECALC_TRIGGER = {
  RULE_IMMEDIATE: 'RULE_IMMEDIATE',
  DISPUTE_NEW_DRAFT: 'DISPUTE_NEW_DRAFT',
  MANUAL_RECALC: 'MANUAL_RECALC',
} as const;
export type RecalcTrigger = (typeof RECALC_TRIGGER)[keyof typeof RECALC_TRIGGER];

/** 校验状态流转是否合法。 */
export function canTransition(from: SettleStatus, to: SettleStatus): boolean {
  return ALLOWED_SETTLE_TRANSITIONS[from].includes(to);
}

/** 判断该结算单是否禁止重算。 */
export function isSettlementImmutable(status: SettleStatus): boolean {
  return IMMUTABLE_SETTLE_STATUSES.includes(status);
}
