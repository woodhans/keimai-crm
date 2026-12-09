/**
 * 绩效规则 DTO 与生效月目标解析（R-A / MR-01~MR-04）。
 *
 * 防双写第一层：本 Zod Schema 是写入白名单，不包含任何只读基线字段。
 * 未知字段被 strip 丢弃；服务端随后强制覆盖只读基线，DB 触发器做第三层兜底。
 *
 * 生效月目标优先级：USER 显式月目标 > USER 日目标 x 22 > GLOBAL 月目标。
 * 结算基准恒为当月生效月目标；日目标不直接参与结算公式。
 * 月中修改默认次月 1 日生效；CONFIRMED / PAID 永不重算。
 */

import { z } from 'zod';
import { RULE_SCOPE, ENABLED_RULE_SCOPES, WORKDAYS_PER_MONTH } from '../enums/performance.enum';

export const performanceRuleSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  scopeType: z.enum([RULE_SCOPE.GLOBAL, RULE_SCOPE.USER] as const),
  scopeId: z.number().int().nonnegative().default(0),
  salaryAmount: z
    .string()
    .regex(/^\d{1,10}(\.\d{1,2})?$/)
    .default('10000.00'),
  dailyTarget: z.number().int().positive().nullable().default(30),
  monthlyTarget: z.number().int().positive().nullable().default(660),
  settleMode: z.literal('LINEAR').default('LINEAR'),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  immediateRecalc: z.boolean().default(false),
  changeReason: z.string().max(512).nullable().default(null),
  version: z.number().int().positive().default(1),
});

export type PerformanceRuleDto = z.infer<typeof performanceRuleSchema>;

export interface MonthlyTargetResolutionInput {
  /** USER 级显式月目标；未设置传 null。 */
  readonly userExplicitMonthlyTarget: number | null;
  /** USER 级日目标；未设置传 null。 */
  readonly userDailyTarget: number | null;
  /** GLOBAL 月目标，必填。 */
  readonly globalMonthlyTarget: number;
}

export interface MonthlyTargetResolution {
  readonly effectiveMonthlyTarget: number;
  readonly source: 'USER_EXPLICIT_MONTHLY' | 'USER_DAILY_TIMES_WORKDAYS' | 'GLOBAL_MONTHLY';
  /** 日目标仅作过程展示与提醒，绝不作为结算因子。 */
  readonly dailyTargetForDisplay: number | null;
  readonly workdaysPerMonth: typeof WORKDAYS_PER_MONTH;
}

/**
 * 纯函数：按 MR-02 优先级解析当月生效月目标 M_eff。
 * 系数 22 固定，不随实际工作日、节假日、请假浮动。
 */
export function resolveEffectiveMonthlyTarget(
  input: MonthlyTargetResolutionInput,
): MonthlyTargetResolution {
  const { userExplicitMonthlyTarget, userDailyTarget, globalMonthlyTarget } = input;

  if (!Number.isInteger(globalMonthlyTarget) || globalMonthlyTarget <= 0) {
    throw new RangeError('globalMonthlyTarget must be a positive integer');
  }
  if (
    userExplicitMonthlyTarget !== null &&
    (!Number.isInteger(userExplicitMonthlyTarget) || userExplicitMonthlyTarget <= 0)
  ) {
    throw new RangeError('userExplicitMonthlyTarget must be a positive integer or null');
  }
  if (userDailyTarget !== null && (!Number.isInteger(userDailyTarget) || userDailyTarget <= 0)) {
    throw new RangeError('userDailyTarget must be a positive integer or null');
  }

  let effectiveMonthlyTarget: number;
  let source: MonthlyTargetResolution['source'];

  if (userExplicitMonthlyTarget !== null) {
    effectiveMonthlyTarget = userExplicitMonthlyTarget;
    source = 'USER_EXPLICIT_MONTHLY';
  } else if (userDailyTarget !== null) {
    effectiveMonthlyTarget = userDailyTarget * WORKDAYS_PER_MONTH;
    source = 'USER_DAILY_TIMES_WORKDAYS';
  } else {
    effectiveMonthlyTarget = globalMonthlyTarget;
    source = 'GLOBAL_MONTHLY';
  }

  return {
    effectiveMonthlyTarget,
    source,
    dailyTargetForDisplay: userDailyTarget,
    workdaysPerMonth: WORKDAYS_PER_MONTH,
  };
}

/** 校验作用域是否为本迭代允许写入的类型。 */
export function isRuleScopeWritable(scopeType: string): boolean {
  return (ENABLED_RULE_SCOPES as readonly string[]).includes(scopeType);
}
