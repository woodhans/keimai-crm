/**
 * 有效通话阈值三级。优先级 L3 > L2 > L1。
 * L1 是代码常量（30 秒），不入库、不可改、不可删，仅兜底。
 * L2 是 threshold_config 的 GLOBAL 行（scope_id = 0），L3 是 CUSTOMER 行。
 * 唯一可编辑入口是 threshold_config；performance_rule 的只读基线不是第二入口。
 */
export const THRESHOLD_LEVEL = {
  L1: 'L1',
  L2: 'L2',
  L3: 'L3',
} as const;

export type ThresholdLevel = (typeof THRESHOLD_LEVEL)[keyof typeof THRESHOLD_LEVEL];

/** 求值顺序：先客户级，再全局级，最后出厂兜底。 */
export const THRESHOLD_PRIORITY: readonly ThresholdLevel[] = [
  THRESHOLD_LEVEL.L3,
  THRESHOLD_LEVEL.L2,
  THRESHOLD_LEVEL.L1,
] as const;

export const THRESHOLD_SCOPE = {
  GLOBAL: 'GLOBAL',
  CUSTOMER: 'CUSTOMER',
} as const;

export type ThresholdScope = (typeof THRESHOLD_SCOPE)[keyof typeof THRESHOLD_SCOPE];

/** GLOBAL 行的 scope_id 恒为 0。 */
export const GLOBAL_SCOPE_ID = 0 as const;

/** 出厂兜底常量，禁止写入 sys_config。 */
export const L1_FACTORY_DEFAULT_SEC = 30 as const;

/** 阈值合法区间，闭区间整数秒。 */
export const THRESHOLD_SEC_MIN = 1 as const;
export const THRESHOLD_SEC_MAX = 600 as const;

export const THRESHOLD_CONFIG_STATUS = {
  ENABLED: 'ENABLED',
  DISABLED: 'DISABLED',
} as const;

export type ThresholdConfigStatus =
  (typeof THRESHOLD_CONFIG_STATUS)[keyof typeof THRESHOLD_CONFIG_STATUS];

export const THRESHOLD_CHANGE_ACTION = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DISABLE: 'DISABLE',
  FORCE_OVERRIDE: 'FORCE_OVERRIDE',
} as const;

export type ThresholdChangeAction =
  (typeof THRESHOLD_CHANGE_ACTION)[keyof typeof THRESHOLD_CHANGE_ACTION];

/** 校验阈值取值：必须是 [1, 600] 内的整数。 */
export function isValidThresholdSec(value: number): boolean {
  return Number.isInteger(value) && value >= THRESHOLD_SEC_MIN && value <= THRESHOLD_SEC_MAX;
}
