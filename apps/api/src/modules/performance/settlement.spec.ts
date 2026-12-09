/** 结算单测：双算例、封顶、M_eff 三级、不可逆 40915、valid_seconds 三重只读。 */

import { describe, expect, it } from 'vitest';
import {
  ERROR_CODE,
  MONTHLY_TARGET_PRIORITY,
  SETTLE_STATUS,
  SETTLEMENT_EXAMPLES,
  WORKDAYS_PER_MONTH,
} from '@keimai/shared';
import {
  assertRecalcAllowed,
  assertSettleTransition,
  assertValidSecondsReadonly,
  resolveMonthlyTarget,
  settleForMonth,
} from './settlement.domain';
import { BizException } from '../../common/filters/biz.exception';

function settle(validCalls: number, target: number) {
  return settleForMonth({
    validCalls,
    resolution: resolveMonthlyTarget({
      userMonthlyTarget: null,
      userDailyTarget: null,
      globalMonthlyTarget: target,
    }),
    salaryAmount: '10000.00',
    ruleScopeSnapshot: 'GLOBAL',
  });
}

describe('双算例与精度', () => {
  it('500 / 660 -> 7575.76', () => {
    const result = settle(500, 660);
    expect(result.payableAmount).toBe('7575.76');
    expect(result.completionRate).toBe('0.7575757576');
  });

  it('400 / 440 -> 9090.91（USER 日 20 x 22）', () => {
    const resolution = resolveMonthlyTarget({
      userMonthlyTarget: null,
      userDailyTarget: 20,
      globalMonthlyTarget: 660,
    });
    expect(resolution.target).toBe(440);
    expect(resolution.source).toBe(MONTHLY_TARGET_PRIORITY[1]);
    const result = settleForMonth({
      validCalls: 400,
      resolution,
      salaryAmount: '10000.00',
      ruleScopeSnapshot: 'USER',
    });
    expect(result.payableAmount).toBe('9090.91');
  });

  it('shared 的两个固定算例与本地调用结果逐字一致', () => {
    for (const example of SETTLEMENT_EXAMPLES) {
      expect(settle(example.validCalls, example.monthlyTarget).payableAmount).toBe(
        example.expectedPayableAmount,
      );
    }
  });

  it('超额封顶 10000.00 且 completion_rate 存未截断原值再封顶', () => {
    const result = settle(900, 660);
    expect(result.capped).toBe(true);
    expect(result.payableAmount).toBe('10000.00');
    // shared computeSettlement 的 stored 字符串不做尾部补零；落 DECIMAL(20,10) 后为 1.0000000000。
    expect(result.completionRate).toBe('1');
  });

  it('零有效通话 -> 0.00，非 NaN', () => {
    expect(settle(0, 660).payableAmount).toBe('0.00');
  });
});

describe('M_eff 三级优先级', () => {
  it('USER 显式月 > USER 日 x22 > GLOBAL 月', () => {
    expect(
      resolveMonthlyTarget({
        userMonthlyTarget: 800,
        userDailyTarget: 20,
        globalMonthlyTarget: 660,
      }),
    ).toMatchObject({ target: 800, source: MONTHLY_TARGET_PRIORITY[0] });
    expect(
      resolveMonthlyTarget({
        userMonthlyTarget: null,
        userDailyTarget: 20,
        globalMonthlyTarget: 660,
      }),
    ).toMatchObject({ target: 20 * WORKDAYS_PER_MONTH, source: MONTHLY_TARGET_PRIORITY[1] });
    expect(
      resolveMonthlyTarget({
        userMonthlyTarget: null,
        userDailyTarget: null,
        globalMonthlyTarget: 660,
      }),
    ).toMatchObject({ target: 660, source: MONTHLY_TARGET_PRIORITY[2] });
  });

  it('0 / 负数不视为有效显式目标，自动回落', () => {
    expect(
      resolveMonthlyTarget({ userMonthlyTarget: 0, userDailyTarget: -1, globalMonthlyTarget: 660 })
        .target,
    ).toBe(660);
  });
});

describe('DRAFT -> CONFIRMED -> PAID 不可逆', () => {
  it('合法流转通过', () => {
    expect(() =>
      assertSettleTransition(SETTLE_STATUS.DRAFT, SETTLE_STATUS.CONFIRMED),
    ).not.toThrow();
    expect(() => assertSettleTransition(SETTLE_STATUS.CONFIRMED, SETTLE_STATUS.PAID)).not.toThrow();
  });

  it.each([
    [SETTLE_STATUS.CONFIRMED, SETTLE_STATUS.DRAFT],
    [SETTLE_STATUS.PAID, SETTLE_STATUS.CONFIRMED],
    [SETTLE_STATUS.DRAFT, SETTLE_STATUS.PAID],
  ])('%s -> %s → 40915', (from, to) => {
    try {
      assertSettleTransition(from, to);
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.SETTLEMENT_IRREVERSIBLE);
    }
  });

  it('CONFIRMED / PAID 禁止重算', () => {
    expect(() => assertRecalcAllowed(SETTLE_STATUS.CONFIRMED)).toThrow(BizException);
    expect(() => assertRecalcAllowed(SETTLE_STATUS.PAID)).toThrow(BizException);
    expect(() => assertRecalcAllowed(SETTLE_STATUS.DRAFT)).not.toThrow();
  });
});

describe('valid_seconds 三重只读（应用层第 2 层）', () => {
  it('未传值取基线；传相同值放行；传不同值 → 42208', () => {
    expect(assertValidSecondsReadonly(undefined, 30)).toBe(30);
    expect(assertValidSecondsReadonly(30, 30)).toBe(30);
    try {
      assertValidSecondsReadonly(99, 30);
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.READ_ONLY_BASELINE_EDIT);
    }
  });
});

describe('B3 固化契约：不反查阈值', () => {
  it('结算入参只有固化通话数 + 目标 + 工资，没有任何 thresholdSec 字段', () => {
    const keys = Object.keys(
      settleForMonth({
        validCalls: 500,
        resolution: resolveMonthlyTarget({
          userMonthlyTarget: null,
          userDailyTarget: null,
          globalMonthlyTarget: 660,
        }),
        salaryAmount: '10000.00',
        ruleScopeSnapshot: 'GLOBAL',
      }),
    );
    expect(keys).not.toContain('thresholdSec');
    expect(keys).toContain('calcDetail');
  });
});
