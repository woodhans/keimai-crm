/** CH-52：HTTP 与 WS 共用的 access token 校验入口回归。 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { ROLE } from '@keimai/shared';
import { loadJwtConfig } from '../../config/jwt.config';
import { JwtAuthGuard } from './jwt-auth.guard';

beforeAll(() => {
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-for-ws-guard';
});

function makeGuard(blacklistHas = vi.fn().mockResolvedValue(false)) {
  const guard = new JwtAuthGuard(
    new JwtService(),
    { has: blacklistHas } as never,
    { getAllAndOverride: vi.fn() } as never,
  );
  return { guard, blacklistHas };
}

function sign(overrides: Record<string, unknown> = {}, secret?: string): string {
  const cfg = loadJwtConfig();
  return new JwtService().sign(
    {
      sub: 4,
      account: 'chen_cy',
      role: ROLE.SALES,
      supervisorId: 11,
      tokenId: 't-1',
      type: 'access',
      ...overrides,
    },
    {
      secret: secret ?? cfg.accessSecret,
      issuer: cfg.issuer,
      audience: cfg.audience,
      expiresIn: '1h',
    },
  );
}

describe('JwtAuthGuard.verifyAccessToken', () => {
  it('合法 access token 返回 AuthenticatedUser', async () => {
    const { guard } = makeGuard();
    const actor = await guard.verifyAccessToken(sign());
    expect(actor).toEqual({
      id: 4,
      account: 'chen_cy',
      role: ROLE.SALES,
      supervisorId: 11,
      tokenId: 't-1',
    });
  });

  it('错误签名 / 非 access 类型 / 未知角色一律返回 null', async () => {
    const { guard } = makeGuard();
    expect(await guard.verifyAccessToken(sign({}, 'wrong-secret'))).toBeNull();
    expect(await guard.verifyAccessToken(sign({ type: 'refresh' }))).toBeNull();
    expect(await guard.verifyAccessToken(sign({ role: 'SUPER_ADMIN' }))).toBeNull();
    expect(await guard.verifyAccessToken('garbage')).toBeNull();
  });

  it('黑名单命中（登出 / refresh 旋转）立即返回 null', async () => {
    const { guard, blacklistHas } = makeGuard(vi.fn().mockResolvedValue(true));
    expect(await guard.verifyAccessToken(sign())).toBeNull();
    expect(blacklistHas).toHaveBeenCalledWith('t-1');
  });

  it('canActivate 与 verifyAccessToken 共用同一判据', async () => {
    const { guard, blacklistHas } = makeGuard(vi.fn().mockResolvedValue(true));
    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: `Bearer ${sign()}` } }),
      }),
    };
    await expect(guard.canActivate(context as never)).rejects.toMatchObject({ code: 40101 });
    expect(blacklistHas).toHaveBeenCalledWith('t-1');
  });
});
