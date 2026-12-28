/** login argon2id 正确/错误口令 + 停用状态拒绝。纯 mock，不连数据库。 */

import { describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import { ERROR_CODE, ROLE } from '@keimai/shared';
import { AuthService } from './auth.service';

function makeService(pwdHash: string, status = 1): AuthService {
  const users = {
    createQueryBuilder: () => ({
      addSelect: () => ({
        where: () => ({
          getOne: () =>
            Promise.resolve({
              id: 1,
              account: 'admin',
              role: ROLE.ADMIN,
              status,
              supervisorId: null,
              pwdHash,
            }),
        }),
      }),
    }),
    findOne: () =>
      Promise.resolve({ id: 1, account: 'admin', role: ROLE.ADMIN, status, supervisorId: null }),
  };
  const jwt = {
    sign: vi.fn(() => 'signed-token'),
    verify: vi.fn(() => ({
      sub: 1,
      account: 'admin',
      role: ROLE.ADMIN,
      tokenId: 't1',
      type: 'access',
    })),
  };
  const guard = { revoke: vi.fn().mockResolvedValue(undefined) };
  return new AuthService(users as never, jwt as never, guard as never);
}

describe('login argon2id', () => {
  const correct = 'Correct-Horse-Battery#2026';

  it('正确口令签发 access/refresh', async () => {
    const hash = await argon2.hash(correct);
    const result = await makeService(hash).login('admin', correct);
    expect(result.accessToken).toBe('signed-token');
    expect(result.refreshToken).toBe('signed-token');
    expect(result.user.role).toBe(ROLE.ADMIN);
  });

  it('错误口令抛 40101', async () => {
    const hash = await argon2.hash(correct);
    await expect(makeService(hash).login('admin', 'wrong-password')).rejects.toMatchObject({
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });

  it('非法哈希不崩溃，按错误处理', async () => {
    await expect(makeService('not-an-argon-hash').login('admin', correct)).rejects.toMatchObject({
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });

  it('status=0（禁用）账号拒绝登录', async () => {
    const hash = await argon2.hash(correct);
    await expect(makeService(hash, 0).login('admin', correct)).rejects.toMatchObject({
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });
});

/** refresh 旋转 / 登出后的重放防护（@Public 端点必须自查黑名单）。 */
function makeRefreshService(): {
  svc: AuthService;
  revoked: Set<string>;
  guard: { revoke: ReturnType<typeof vi.fn>; isRevoked: ReturnType<typeof vi.fn> };
} {
  const revoked = new Set<string>();
  const users = {
    findOne: () =>
      Promise.resolve({
        id: 1,
        account: 'admin',
        role: ROLE.ADMIN,
        status: 1,
        supervisorId: null,
      }),
  };
  const jwt = {
    sign: vi.fn(() => 'new-token'),
    verify: vi.fn(() => ({
      sub: 1,
      account: 'admin',
      role: ROLE.ADMIN,
      tokenId: 't1',
      type: 'access',
    })),
  };
  const guard = {
    revoke: vi.fn(async (tokenId: string) => {
      revoked.add(tokenId);
    }),
    isRevoked: vi.fn(async (tokenId: string) => revoked.has(tokenId)),
  };
  return { svc: new AuthService(users as never, jwt as never, guard as never), revoked, guard };
}

describe('refresh 旋转与登出', () => {
  it('旋转后同一个 refreshToken 不能再用', async () => {
    const { svc } = makeRefreshService();
    const first = await svc.refresh('refresh-token');
    expect(first.accessToken).toBe('new-token');

    await expect(svc.refresh('refresh-token')).rejects.toMatchObject({
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });

  it('登出后 refreshToken 不能换新令牌', async () => {
    const { svc } = makeRefreshService();
    await svc.logout('t1');

    await expect(svc.refresh('refresh-token')).rejects.toMatchObject({
      code: ERROR_CODE.UNAUTHORIZED,
    });
  });

  it('拉黑 TTL 覆盖 refresh 有效期（CH-56 默认 365d = 31536000s）', async () => {
    const { svc, guard } = makeRefreshService();
    await svc.logout('t1');

    expect(guard.revoke).toHaveBeenCalledWith('t1', 31536000);
  });
});
