/**
 * readSessionFromToken 纯函数单测。
 *
 * 覆盖 F5 刷新后会话丢失（P0 缺陷 #67）的核心行为：
 * 合法 token → 恢复角色/用户；空/损坏/非 access → null；未知角色 → 降级 SALES。
 *
 * 该函数**不依赖浏览器**（无 localStorage、无 DOM），故可用 node 环境直接测。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLE } from '@keimai/shared';
import {
  clearRememberedCredentials,
  readRememberedCredentials,
  readSessionFromToken,
  saveRememberedCredentials,
} from './auth';

/** 构造一个签名无关的 JWT（payload 段可解即可，本函数不校验签名）。 */
function makeToken(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  const base64url = Buffer.from(json, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${base64url}.signature`;
}

const VALID_PAYLOAD = {
  sub: 1,
  account: 'admin',
  role: 'ADMIN',
  supervisorId: null,
  tokenId: 't-1',
  type: 'access',
  exp: 4102444800,
};

describe('readSessionFromToken', () => {
  it('合法 access token → 恢复 role 与 user', () => {
    const session = readSessionFromToken(makeToken(VALID_PAYLOAD));
    expect(session).not.toBeNull();
    expect(session?.role).toBe(ROLE.ADMIN);
    expect(session?.user.id).toBe(1);
    expect(session?.user.account).toBe('admin');
  });

  it('supervisor 角色正确解析', () => {
    const session = readSessionFromToken(
      makeToken({ ...VALID_PAYLOAD, role: 'SUPERVISOR', sub: 7 }),
    );
    expect(session?.role).toBe(ROLE.SUPERVISOR);
    expect(session?.user.id).toBe(7);
  });

  it('未知角色降级为 SALES（绝不放大权限）', () => {
    const session = readSessionFromToken(makeToken({ ...VALID_PAYLOAD, role: 'ROOT' }));
    expect(session?.role).toBe(ROLE.SALES);
  });

  it('空 token / null → null', () => {
    expect(readSessionFromToken(null)).toBeNull();
    expect(readSessionFromToken('')).toBeNull();
  });

  it('非三段式 token → null', () => {
    expect(readSessionFromToken('not-a-jwt')).toBeNull();
    expect(readSessionFromToken('a.b')).toBeNull();
  });

  it('payload 损坏（非法 base64 / 非 JSON）→ null，不抛异常', () => {
    expect(readSessionFromToken('h.@@@@.s')).toBeNull();
    expect(readSessionFromToken('h.bm90LWpzb24.s')).toBeNull();
  });

  it('payload 不是对象（如数组/字符串）→ null', () => {
    const arr = Buffer.from('[1,2]', 'utf8').toString('base64url');
    expect(readSessionFromToken(`h.${arr}.s`)).toBeNull();
    const str = Buffer.from('"hi"', 'utf8').toString('base64url');
    expect(readSessionFromToken(`h.${str}.s`)).toBeNull();
  });

  it('type 非 access（refresh token）→ null，不误用长有效期令牌', () => {
    expect(readSessionFromToken(makeToken({ ...VALID_PAYLOAD, type: 'refresh' }))).toBeNull();
  });

  it('缺 role / account / sub → null', () => {
    const noRole = { ...VALID_PAYLOAD };
    delete (noRole as Record<string, unknown>)['role'];
    expect(readSessionFromToken(makeToken(noRole))).toBeNull();
    const noAccount = { ...VALID_PAYLOAD };
    delete (noAccount as Record<string, unknown>)['account'];
    expect(readSessionFromToken(makeToken(noAccount))).toBeNull();
    const noSub = { ...VALID_PAYLOAD };
    delete (noSub as Record<string, unknown>)['sub'];
    expect(readSessionFromToken(makeToken(noSub))).toBeNull();
  });

  it('载荷含额外字段（supervisorId）时不影响恢复结果', () => {
    const session = readSessionFromToken(makeToken({ ...VALID_PAYLOAD, supervisorId: 3 }));
    expect(session?.role).toBe(ROLE.ADMIN);
    expect(session?.user.id).toBe(1);
  });
});

describe('CH-67 记住账号密码', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string): string | null => store.get(k) ?? null,
      setItem: (k: string, v: string): void => {
        store.set(k, v);
      },
      removeItem: (k: string): void => {
        store.delete(k);
      },
    };
  });
  afterEach(() => {
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  });

  it('默认记住开启，保存后可恢复账号密码，取消勾选后清空', () => {
    expect(readRememberedCredentials()).toEqual({ account: '', password: '', remember: true });
    saveRememberedCredentials('chen_cy', 'secret');
    expect(readRememberedCredentials()).toEqual({
      account: 'chen_cy',
      password: 'secret',
      remember: true,
    });
    clearRememberedCredentials();
    expect(readRememberedCredentials()).toEqual({ account: '', password: '', remember: false });
  });
});
