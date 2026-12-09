/**
 * withNamespace 纯函数单测。
 *
 * ★ 为什么必须幂等且剥离 pathname：
 *   socket.io-client v4 的命名空间**由 URI 的 pathname 决定**（不是 opts.path，
 *   那是 engine.io 传输路径）。若 base 已含 `/km` 再追加会变成 `/km/km`；
 *   若 base 带其它路径（如 `/ws/`）会得到 `/ws/km`，与服务端 `/km` 不匹配 ⇒
 *   握手成功却收不到任何事件。故命名空间必须**恒为 `/km`**。
 */

import { describe, expect, it } from 'vitest';
import { withNamespace } from './useWsEvent';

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
