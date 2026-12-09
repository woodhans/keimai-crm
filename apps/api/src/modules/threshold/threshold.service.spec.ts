/** 阈值单测：L3>L2>L1、停用回落、提交即生效且历史零回溯、范围校验 42202。 */

import { describe, expect, it } from 'vitest';
import {
  ERROR_CODE,
  L1_FACTORY_DEFAULT_SEC,
  THRESHOLD_LEVEL,
  THRESHOLD_SCOPE,
} from '@keimai/shared';
import { resolveEffective, type EffectiveCandidate } from './threshold.service';
import { parseUpsertThreshold } from './threshold.dto';
import { BizException } from '../../common/filters/biz.exception';

function candidate(sec: number, level: 'L2' | 'L3', id: number): EffectiveCandidate {
  return { sec, level, configId: id, effectiveFrom: '2026-01-01T00:00:00.000Z' };
}

describe('resolveEffective 三级优先级', () => {
  it('L3 客户级优先于 L2 全局级', () => {
    const result = resolveEffective(
      {
        [`C:42`]: candidate(120, THRESHOLD_LEVEL.L3 as 'L3', 3),
        L2: candidate(60, THRESHOLD_LEVEL.L2 as 'L2', 2),
      },
      42,
    );
    expect(result).toMatchObject({ sec: 120, level: THRESHOLD_LEVEL.L3, configId: 3 });
  });

  it('无 L3 时回落 L2；有客户号但没有 L3 行也不能误命中', () => {
    const result = resolveEffective({ L2: candidate(60, THRESHOLD_LEVEL.L2 as 'L2', 2) }, 42);
    expect(result).toMatchObject({ sec: 60, level: THRESHOLD_LEVEL.L2, configId: 2 });
  });

  it('L3/L2 全缺时回落到 L1 出厂 30 秒，configId 为 null', () => {
    const result = resolveEffective({}, undefined);
    expect(result.sec).toBe(L1_FACTORY_DEFAULT_SEC);
    expect(result.level).toBe(THRESHOLD_LEVEL.L1);
    expect(result.configId).toBeNull();
  });

  it('停用 L3（不出现在候选中）后历史通话不变：判定快照与配置解耦', () => {
    const before = resolveEffective(
      {
        'C:9': candidate(90, THRESHOLD_LEVEL.L3 as 'L3', 9),
        L2: candidate(45, THRESHOLD_LEVEL.L2 as 'L2', 1),
      },
      9,
    );
    const after = resolveEffective({ L2: candidate(45, THRESHOLD_LEVEL.L2 as 'L2', 1) }, 9);
    // 配置回落只影响新签发；已固化快照保持 before.sec，不被回写。
    expect(before.sec).toBe(90);
    expect(after.sec).toBe(45);
  });
});

describe('阈值入参校验', () => {
  it('合法区间 1 与 600 均通过；scope/scopeId 一致', () => {
    expect(
      parseUpsertThreshold({
        scopeType: THRESHOLD_SCOPE.GLOBAL,
        scopeId: 0,
        thresholdSec: 1,
      }).thresholdSec,
    ).toBe(1);
    expect(
      parseUpsertThreshold({
        scopeType: THRESHOLD_SCOPE.CUSTOMER,
        scopeId: 7,
        thresholdSec: 600,
      }).thresholdSec,
    ).toBe(600);
  });

  it.each([0, 601, 30.5, -1])('越界 %s 秒 → 42202', (sec) => {
    try {
      parseUpsertThreshold({ scopeType: THRESHOLD_SCOPE.GLOBAL, scopeId: 0, thresholdSec: sec });
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.THRESHOLD_OUT_OF_RANGE);
    }
  });

  it('GLOBAL 行夹带非零 scopeId → 42201（不静默纠正）', () => {
    try {
      parseUpsertThreshold({ scopeType: THRESHOLD_SCOPE.GLOBAL, scopeId: 5, thresholdSec: 30 });
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.VALIDATION_FAILED);
    }
  });

  it('zod 默认 strip：夹带只读基线字段不改变结果', () => {
    const parsed = parseUpsertThreshold({
      scopeType: THRESHOLD_SCOPE.GLOBAL,
      scopeId: 0,
      thresholdSec: 30,
      readOnlyBaseline: 999,
    });
    expect(Object.keys(parsed)).not.toContain('readOnlyBaseline');
  });
});
