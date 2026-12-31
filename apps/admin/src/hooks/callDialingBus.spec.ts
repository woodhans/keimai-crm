/**
 * CH-53：callDialingBus 纯逻辑单测。
 *
 * 覆盖：同账号跳转 / 异账号不跳 / 开关关闭 / 非法 customerId /
 * eventId 去重 / 自动跳转开关持久化。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_NAME, type CallDialingPayload } from '@keimai/shared';
import {
  AUTO_JUMP_KEY,
  emitCallDialing,
  readAutoJump,
  setAutoJump,
  shouldRedirectOnCallDialing,
  subscribeCallDialing,
  type CallDialingEnvelope,
} from './callDialingBus';

function makePayload(overrides: Partial<CallDialingPayload> = {}): CallDialingPayload {
  return {
    salesId: 4,
    customerId: 3062,
    callToken: 'token-001',
    sourceSim: null,
    issuedAt: '2026-12-26T08:00:00.000Z',
    manualDial: false,
    ...overrides,
  };
}

function makeEnvelope(eventId: string, payload: CallDialingPayload): CallDialingEnvelope {
  return {
    eventId,
    eventName: EVENT_NAME.CALL_DIALING,
    payload,
  };
}

function installMemoryStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      store.set(key, value);
    },
    removeItem: (key: string): void => {
      store.delete(key);
    },
    clear: (): void => {
      store.clear();
    },
  };
  vi.stubGlobal('localStorage', storage);
  return store;
}

describe('CH-53 callDialingBus', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('shouldRedirectOnCallDialing', () => {
    it('同账号且开关开启 → 允许跳转', () => {
      expect(shouldRedirectOnCallDialing(makePayload(), 4, true)).toBe(true);
    });

    it('异账号 → 不跳转', () => {
      expect(shouldRedirectOnCallDialing(makePayload(), 9, true)).toBe(false);
    });

    it('开关关闭 → 不跳转', () => {
      expect(shouldRedirectOnCallDialing(makePayload(), 4, false)).toBe(false);
    });

    it('未登录（currentUserId 为 null）→ 不跳转', () => {
      expect(shouldRedirectOnCallDialing(makePayload(), null, true)).toBe(false);
    });

    it('payload 缺失 → 不跳转', () => {
      expect(shouldRedirectOnCallDialing(undefined, 4, true)).toBe(false);
    });

    it('customerId 非法（0 / 负数 / 小数）→ 不跳转', () => {
      expect(shouldRedirectOnCallDialing(makePayload({ customerId: 0 }), 4, true)).toBe(false);
      expect(shouldRedirectOnCallDialing(makePayload({ customerId: -1 }), 4, true)).toBe(false);
      expect(shouldRedirectOnCallDialing(makePayload({ customerId: 1.5 }), 4, true)).toBe(false);
    });

    it('手动拨号命中客户（manualDial=true）同样允许跳转', () => {
      expect(
        shouldRedirectOnCallDialing(makePayload({ manualDial: true }), 4, true),
      ).toBe(true);
    });
  });

  describe('readAutoJump / setAutoJump', () => {
    it('默认开启', () => {
      expect(readAutoJump()).toBe(true);
    });

    it('关闭后读取为 false，重新开启后读取为 true', () => {
      const store = installMemoryStorage();
      setAutoJump(false);
      expect(store.get(AUTO_JUMP_KEY)).toBe('0');
      expect(readAutoJump()).toBe(false);

      setAutoJump(true);
      expect(store.get(AUTO_JUMP_KEY)).toBe('1');
      expect(readAutoJump()).toBe(true);
    });
  });

  describe('emitCallDialing / subscribeCallDialing', () => {
    it('按 eventId 去重，同一事件只分发一次', () => {
      const listener = vi.fn();
      const unsubscribe = subscribeCallDialing(listener);
      const envelope = makeEnvelope('evt-100', makePayload());

      emitCallDialing(envelope);
      emitCallDialing(envelope);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(envelope);

      unsubscribe();
    });

    it('退订后不再收到事件', () => {
      const listener = vi.fn();
      const unsubscribe = subscribeCallDialing(listener);
      emitCallDialing(makeEnvelope('evt-200', makePayload()));
      unsubscribe();
      emitCallDialing(makeEnvelope('evt-201', makePayload()));
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('缺少 eventId 的事件被忽略', () => {
      const listener = vi.fn();
      const unsubscribe = subscribeCallDialing(listener);
      emitCallDialing({ eventName: EVENT_NAME.CALL_DIALING, payload: makePayload() });
      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });

    it('多个监听器都能收到同一个新事件', () => {
      const first = vi.fn();
      const second = vi.fn();
      const off1 = subscribeCallDialing(first);
      const off2 = subscribeCallDialing(second);
      const envelope = makeEnvelope('evt-300', makePayload());

      emitCallDialing(envelope);
      expect(first).toHaveBeenCalledWith(envelope);
      expect(second).toHaveBeenCalledWith(envelope);

      off1();
      off2();
    });
  });
});

describe('CH-68 管理员绝不跳转', () => {
  it('即使同账号且开关开启，ADMIN 角色也返回 false', () => {
    expect(shouldRedirectOnCallDialing(makePayload(), 4, true, 'ADMIN')).toBe(false);
    expect(shouldRedirectOnCallDialing(makePayload(), 4, true, 'SALES')).toBe(true);
  });
});
