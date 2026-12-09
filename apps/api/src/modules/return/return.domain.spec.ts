/** 回流状态机全分支单测：单次即回流 / 冷却仅来源业务员 / IVR 与网络错误不回流不计数。 */

import { describe, expect, it } from 'vitest';
import { RETURN_REASON_CODE, SYSTEM_TAG_CODE, TRIGGER_TYPE } from '@keimai/shared';
import {
  COOLDOWN_MS,
  activeTrigger,
  belongMonth,
  cooldownAllows,
  isInvalidTouch,
  nextReturnSeq,
  shouldReturn,
  systemTagCodeFor,
  systemTagContent,
} from './return.domain';

describe('单次无效触达即回流（无 N 门槛 / 无月上限 / 无工单）', () => {
  it('任意可回流原因第一次触达即触发', () => {
    for (const code of [
      RETURN_REASON_CODE.NOT_CONNECTED,
      RETURN_REASON_CODE.BUSY,
      RETURN_REASON_CODE.REJECTED,
      RETURN_REASON_CODE.EMPTY_NUMBER,
      RETURN_REASON_CODE.POWERED_OFF,
      RETURN_REASON_CODE.DURATION_SHORT,
      RETURN_REASON_CODE.CALLBACK_LATER,
      RETURN_REASON_CODE.NO_VALID_COMM,
    ]) {
      expect(shouldReturn(code)).toBe(true);
      expect(isInvalidTouch(code)).toBe(true);
      expect(activeTrigger(code)).toBe(TRIGGER_TYPE.INSTANT);
    }
  });

  it('回流序号每次 +1，与月内次数无关', () => {
    expect(nextReturnSeq(0)).toBe(1);
    expect(nextReturnSeq(17)).toBe(18);
  });

  it('不产生 AUTO_N / 工单：activeTrigger 只返回 INSTANT', () => {
    expect(activeTrigger(RETURN_REASON_CODE.BUSY)).toBe(TRIGGER_TYPE.INSTANT);
  });
});

describe('VOICEMAIL_IVR / NETWORK_ERROR 不回流不计数', () => {
  it('不触发回流', () => {
    expect(shouldReturn(RETURN_REASON_CODE.VOICEMAIL_IVR)).toBe(false);
    expect(shouldReturn(RETURN_REASON_CODE.NETWORK_ERROR)).toBe(false);
  });

  it('不计无效触达', () => {
    expect(isInvalidTouch(RETURN_REASON_CODE.VOICEMAIL_IVR)).toBe(false);
    expect(isInvalidTouch(RETURN_REASON_CODE.NETWORK_ERROR)).toBe(false);
  });

  it('不产生主动回流事件类型', () => {
    expect(activeTrigger(RETURN_REASON_CODE.VOICEMAIL_IVR)).toBe(TRIGGER_TYPE.AUTO_N);
  });
});

describe('24h 冷却仅约束来源业务员', () => {
  const returnedAt = new Date('2026-11-20T10:00:00+08:00');
  const now = returnedAt.getTime() + 1;

  it('来源业务员在 24h 内被拒', () => {
    expect(cooldownAllows(7, 7, returnedAt, now)).toBe(false);
  });

  it('他人立即可抢', () => {
    expect(cooldownAllows(8, 7, returnedAt, now)).toBe(true);
  });

  it('来源业务员 24h 后放行', () => {
    expect(cooldownAllows(7, 7, returnedAt, now + COOLDOWN_MS)).toBe(true);
  });

  it('无回流记录 / 无来源人 → 任何人可抢', () => {
    expect(cooldownAllows(7, null, returnedAt, now)).toBe(true);
    expect(cooldownAllows(7, 7, null, now)).toBe(true);
  });
});

describe('系统标签文案与归属月', () => {
  it('未接通类归一为 RETURN_NOT_CONNECTED', () => {
    expect(systemTagCodeFor(RETURN_REASON_CODE.BUSY)).toBe(SYSTEM_TAG_CODE.RETURN_NOT_CONNECTED);
    expect(systemTagContent(RETURN_REASON_CODE.BUSY, '张三', '忙碌')).toBe('张三没有打通');
  });

  it('时长短独立成码并使用长文案', () => {
    expect(systemTagCodeFor(RETURN_REASON_CODE.DURATION_SHORT)).toBe(
      SYSTEM_TAG_CODE.RETURN_DURATION_SHORT,
    );
    expect(systemTagContent(RETURN_REASON_CODE.DURATION_SHORT, '张三', '通话时长不足')).toBe(
      '因通话时长不足原因张三未达到有效沟通',
    );
  });

  it('归属月格式 YYYY-MM', () => {
    expect(belongMonth(new Date(2026, 10, 3))).toBe('2026-11');
  });
});
