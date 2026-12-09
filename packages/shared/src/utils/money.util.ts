/**
 * 金额精度工具（设计 §10.4 / R-C）。
 *
 * 铁律：全程使用 decimal.js 高精度十进制；完成率保存未截断原值；
 * 只在最后一步做一次 ROUND_HALF_UP(2)；禁止用展示值或低精度截断值参与乘法。
 * 结算公式：completion_rate = MIN(valid_calls / monthly_target, 1.00)，
 *          payable = ROUND_HALF_UP(salary_amount * completion_rate, 2)，封顶 salary_amount。
 *
 * 双算例（必须出现在静态校验与单测中）：
 *   500 / 660 -> 7575.76
 *   400 / 440 -> 9090.91
 */

import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const MONEY_SCALE = 2 as const;
export const COMPLETION_RATE_STORAGE_SCALE = 10 as const;

export interface SettlementInput {
  /** 当月有效通话数（已去重、排除 IVR、LOW 未复核不计）。 */
  readonly validCalls: number;
  /** 当月生效月目标 M_eff，结算唯一分母。 */
  readonly monthlyTarget: number;
  /** 月绩效工资快照，字符串或数字，禁止浮点二进制误差。 */
  readonly salaryAmount: string | number;
}

export interface SettlementResult {
  /** 未截断原值的十进制字符串，供 completion_rate DECIMAL(20,10) 审计。 */
  readonly completionRateRaw: string;
  /** 落库用 10 位小数（仅为存储精度，不参与任何乘法）。 */
  readonly completionRateStored: string;
  /** 仅用于展示的两位百分数字符串。 */
  readonly completionRateDisplay: string;
  /** 最终金额，已 ROUND_HALF_UP(2)。 */
  readonly payableAmount: string;
  /** 是否命中 100% 封顶。 */
  readonly capped: boolean;
}

export interface SettlementExample {
  readonly name: string;
  readonly validCalls: number;
  readonly monthlyTarget: number;
  readonly salaryAmount: string;
  readonly expectedPayableAmount: string;
}

/** 两个用户指定算例，作为静态常量供 QA 与单测直接引用。 */
export const SETTLEMENT_EXAMPLES: readonly SettlementExample[] = [
  {
    name: 'GLOBAL 660 monthly target, 500 valid calls',
    validCalls: 500,
    monthlyTarget: 660,
    salaryAmount: '10000.00',
    expectedPayableAmount: '7575.76',
  },
  {
    name: 'USER daily target 20 -> 440 monthly target, 400 valid calls',
    validCalls: 400,
    monthlyTarget: 440,
    salaryAmount: '10000.00',
    expectedPayableAmount: '9090.91',
  },
] as const;

/**
 * 纯函数：计算月度结算。不读取任何配置、不写数据库。
 * monthlyTarget 必须为正整数，validCalls 必须为非负整数。
 */
export function computeSettlement(input: SettlementInput): SettlementResult {
  const { validCalls, monthlyTarget, salaryAmount } = input;

  if (!Number.isInteger(validCalls) || validCalls < 0) {
    throw new RangeError('validCalls must be a non-negative integer');
  }
  if (!Number.isInteger(monthlyTarget) || monthlyTarget <= 0) {
    throw new RangeError('monthlyTarget must be a positive integer');
  }

  const salary = new Decimal(salaryAmount);
  if (salary.isNegative()) {
    throw new RangeError('salaryAmount must not be negative');
  }

  const calls = new Decimal(validCalls);
  const target = new Decimal(monthlyTarget);
  const rate = Decimal.min(calls.div(target), new Decimal(1));
  const capped = rate.gte(new Decimal(1));

  // 最后一步才舍入一次，使用 ROUND_HALF_UP 而非银行家舍入。
  const payable = salary.times(rate).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);

  return {
    completionRateRaw: rate.toString(),
    completionRateStored: rate
      .toDecimalPlaces(COMPLETION_RATE_STORAGE_SCALE, Decimal.ROUND_HALF_UP)
      .toString(),
    completionRateDisplay: rate
      .times(100)
      .toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)
      .toString()
      .concat('%'),
    payableAmount: payable.toFixed(MONEY_SCALE),
    capped,
  };
}

/** 把金额格式化为固定两位小数字符串（仅展示，不参与计算）。 */
export function formatMoney(value: string | number): string {
  return new Decimal(value).toFixed(MONEY_SCALE);
}

/** 高精度除法，返回未截断原值字符串。 */
export function divideRaw(numerator: string | number, denominator: string | number): string {
  const divisor = new Decimal(denominator);
  if (divisor.isZero()) {
    throw new RangeError('denominator must not be zero');
  }
  return new Decimal(numerator).div(divisor).toString();
}
