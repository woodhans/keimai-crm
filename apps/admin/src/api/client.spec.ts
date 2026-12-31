/** CH-30：401 自动跳登录页的判定逻辑单测（纯函数，无 DOM 依赖）。 */

import { describe, expect, it } from 'vitest';
import { accessTokenExpiryMs, shouldRedirectToLogin } from './client';

describe('shouldRedirectToLogin — 401 跳转判定', () => {
  it('普通业务接口 401 且当前不在登录页 → 跳转', () => {
    expect(shouldRedirectToLogin('/customers', '/customers')).toBe(true);
    expect(shouldRedirectToLogin('/me/password', '/me')).toBe(true);
    expect(shouldRedirectToLogin('/users', '/')).toBe(true);
  });

  it('登录接口自身密码错误（40101）→ 不跳转，保留错误提示', () => {
    expect(shouldRedirectToLogin('/auth/login', '/login')).toBe(false);
    expect(shouldRedirectToLogin('/auth/login', '/customers')).toBe(false);
  });

  it('当前已在登录页 → 不跳转，避免无意义刷新', () => {
    expect(shouldRedirectToLogin('/customers', '/login')).toBe(false);
    expect(shouldRedirectToLogin('/auth/refresh', '/login')).toBe(false);
  });

  it('refresh 失败且不在登录页 → 跳转（令牌已失效且无法续期）', () => {
    expect(shouldRedirectToLogin('/auth/refresh', '/customers')).toBe(true);
  });

  it('参数缺省时安全降级，不抛错', () => {
    expect(shouldRedirectToLogin()).toBe(true);
    expect(shouldRedirectToLogin(undefined, '')).toBe(true);
    expect(shouldRedirectToLogin('/customers')).toBe(true);
  });
});

describe('CH-67 accessTokenExpiryMs', () => {
  it('解析 JWT exp 并换算毫秒，损坏 token 返回 0', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1_800_000_000 })).toString('base64url');
    expect(accessTokenExpiryMs(`h.${payload}.s`)).toBe(1_800_000_000_000);
    expect(accessTokenExpiryMs('bad-token')).toBe(0);
    expect(accessTokenExpiryMs(null)).toBe(0);
  });
});
