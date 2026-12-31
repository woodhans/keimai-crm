/**
 * withNamespace 纯函数单测。
 *
 * ★ 为什么必须幂等且剥离 pathname：
 *   socket.io-client v4 的命名空间**由 URI 的 pathname 决定**（不是 opts.path，
 *   那是 engine.io 传输路径）。若 base 已含 `/km` 再追加会变成 `/km/km`；
 *   若 base 带其它路径（如 `/ws/`）会得到 `/ws/km`，与服务端 `/km` 不匹配 ⇒
 *   握手成功却收不到任何事件。故命名空间必须**恒为 `/km`**。
 */

import { describe, expect, it, vi } from 'vitest';
import { EVENT_NAME, ROLE } from '@keimai/shared';
import { useAuthStore } from '../stores/auth';
import { subscribeCallDialing } from './callDialingBus';
import { createEnvelopeHandler, withNamespace } from './useWsEvent';

describe('withNamespace', () => {
  it('普通 origin → 追加 /km', () => {
    expect(withNamespace('https://www.chlszkj.com', 'km')).toBe('https://www.chlszkj.com/km');
  });

  it('origin 带末尾斜杠 → 不产生双斜杠', () => {
    expect(withNamespace('https://www.chlszkj.com/', 'km')).toBe('https://www.chlszkj.com/km');
  });

  it('已含 /km → 幂等，不变 /km/km', () => {
    expect(withNamespace('https://www.chlszkj.com/km', 'km')).toBe('https://www.chlszkj.com/km');
  });

  it('已含 /km 且带末尾斜杠 → 幂等', () => {
    expect(withNamespace('https://www.chlszkj.com/km/', 'km')).toBe('https://www.chlszkj.com/km');
  });

  it('base 含其它 pathname → 剥离后命名空间仍为 /km', () => {
    expect(withNamespace('https://host/ws/', 'km')).toBe('https://host/km');
    expect(withNamespace('https://host/ws', 'km')).toBe('https://host/km');
  });

  it('带端口的 origin 正确保留', () => {
    expect(withNamespace('http://127.0.0.1:5199', 'km')).toBe('http://127.0.0.1:5199/km');
  });

  it('namespace 参数带前导斜杠也能正确处理', () => {
    expect(withNamespace('https://host', '/km')).toBe('https://host/km');
  });

  it('空串 → 返回 /km（不抛异常）', () => {
    expect(withNamespace('', 'km')).toBe('/km');
  });
});

describe('createEnvelopeHandler（CH-53 事件分发）', () => {
  it('call.dialing 触发刷新回调并投递到自动跳转总线', () => {
    const onEvent = vi.fn();
    const listener = vi.fn();
    const off = subscribeCallDialing(listener);
    useAuthStore.setState({ user: { id: 4, account: 'chen_cy', role: ROLE.SALES } });
    const envelope = {
      eventId: 'ws-dial-001',
      eventName: EVENT_NAME.CALL_DIALING,
      scope: { type: 'USER', id: 4 },
      payload: {
        salesId: 4,
        customerId: 3062,
        callToken: 'token-001',
        sourceSim: null,
        issuedAt: '2026-12-26T08:00:00.000Z',
        manualDial: false,
      },
    };

    const handler = createEnvelopeHandler(onEvent);
    handler(envelope);
    expect(onEvent).toHaveBeenCalledWith(EVENT_NAME.CALL_DIALING);
    expect(listener).toHaveBeenCalledWith(envelope);

    off();
  });

  it('同一 eventId 重复投递只触发一次跳转总线', () => {
    const onEvent = vi.fn();
    const listener = vi.fn();
    const off = subscribeCallDialing(listener);
    useAuthStore.setState({ user: { id: 4, account: 'chen_cy', role: ROLE.SALES } });
    const envelope = {
      eventId: 'ws-dial-002',
      eventName: EVENT_NAME.CALL_DIALING,
      scope: { type: 'USER', id: 4 },
      payload: {
        salesId: 4,
        customerId: 3062,
        callToken: 'token-002',
        sourceSim: null,
        issuedAt: '2026-12-26T08:00:00.000Z',
        manualDial: false,
      },
    };

    const handler = createEnvelopeHandler(onEvent);
    handler(envelope);
    handler(envelope);
    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(1);

    off();
  });

  it('非白名单事件与非法信封被忽略', () => {
    const onEvent = vi.fn();
    const handler = createEnvelopeHandler(onEvent);
    handler(null);
    handler({ eventName: 123 });
    handler({ eventName: 'unknown.event' });
    expect(onEvent).not.toHaveBeenCalled();
  });
});

describe('CH-66 call.dialing scope 隔离', () => {
  it('非本人 scope 的拨号事件不投递跳转总线', () => {
    useAuthStore.setState({ user: { id: 9, account: 'other', role: ROLE.ADMIN } });
    const onEvent = vi.fn();
    const listener = vi.fn();
    const off = subscribeCallDialing(listener);
    const handler = createEnvelopeHandler(onEvent);
    handler({
      eventId: 'ws-dial-other',
      eventName: EVENT_NAME.CALL_DIALING,
      scope: { type: 'USER', id: 4 },
      payload: {
        salesId: 4,
        customerId: 3062,
        callToken: 'token-other',
        sourceSim: null,
        issuedAt: '2026-12-26T08:00:00.000Z',
        manualDial: false,
      },
    });
    expect(onEvent).toHaveBeenCalledWith(EVENT_NAME.CALL_DIALING);
    expect(listener).not.toHaveBeenCalled();
    off();
  });
});
