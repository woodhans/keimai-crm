/** GET /logs 单测：三角色数据范围、userId 放大被拒/收窄有效、倒序、limit 上限。 */

import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODE, ROLE, type Role } from '@keimai/shared';
import { LogService } from './log.service';
import { LOG_LIMIT_MAX, parseLogQuery } from './log.dto';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';

function actor(role: Role, id = 7): AuthenticatedUser {
  return { id, account: 'u', role, supervisorId: null, tokenId: 't' };
}

function setup(inScopeCount = 1) {
  const qb = {
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue([]),
  };
  const logs = { createQueryBuilder: vi.fn(() => qb) };
  const users = { count: vi.fn().mockResolvedValue(inScopeCount) };
  return { service: new LogService(logs as never, users as never), qb, logs, users };
}

const baseQuery = { limit: 200 };

describe('三角色数据范围', () => {
  it('ADMIN 全量：无 EXISTS 子查询，可按 userId 过滤', async () => {
    const { service, qb } = setup();
    await service.list({ ...baseQuery, userId: 42 }, actor(ROLE.ADMIN));
    const clauses = qb.andWhere.mock.calls.map((c) => String(c[0]));
    expect(clauses.some((c) => c.includes('EXISTS'))).toBe(false);
    expect(clauses.some((c) => c.includes('l.user_id = :userId'))).toBe(true);
  });

  it('SUPERVISOR 仅所辖用户：追加 EXISTS 子查询', async () => {
    const { service, qb } = setup();
    await service.list(baseQuery, actor(ROLE.SUPERVISOR, 7));
    const clauses = qb.andWhere.mock.calls.map((c) => String(c[0]));
    expect(clauses.some((c) => c.includes('supervisor_id = :me'))).toBe(true);
    const args = qb.andWhere.mock.calls.find((c) => String(c[0]).includes('supervisor_id = :me'));
    expect(args?.[1]).toEqual({ me: 7 });
  });

  it('SALES 直接 40302，不查库', async () => {
    const { service, logs } = setup();
    try {
      await service.list(baseQuery, actor(ROLE.SALES));
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }
    expect(logs.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('LogService.canRead 口径与角色矩阵一致', () => {
    expect(LogService.canRead(ROLE.ADMIN)).toBe(true);
    expect(LogService.canRead(ROLE.SUPERVISOR)).toBe(true);
    expect(LogService.canRead(ROLE.SALES)).toBe(false);
  });
});

describe('显式 userId 只收窄不放大', () => {
  it('SUPERVISOR 传所辖 userId → 生效，追加 l.user_id 过滤', async () => {
    const { service, qb, users } = setup(1);
    await service.list({ ...baseQuery, userId: 42 }, actor(ROLE.SUPERVISOR, 7));
    expect(users.count).toHaveBeenCalledWith({ where: { id: 42, supervisorId: 7 } });
    expect(qb.andWhere.mock.calls.some((c) => String(c[0]).includes('l.user_id = :userId'))).toBe(
      true,
    );
  });

  it('SUPERVISOR 传非所辖 userId → 40302，不查日志', async () => {
    const { service, logs } = setup(0);
    try {
      await service.list({ ...baseQuery, userId: 99 }, actor(ROLE.SUPERVISOR, 7));
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as BizException).code).toBe(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }
    expect(logs.createQueryBuilder).not.toHaveBeenCalled();
  });
});

describe('倒序与 limit 上限', () => {
  it('固定按 created_at DESC，limit 传入值生效', async () => {
    const { service, qb } = setup();
    await service.list({ ...baseQuery, limit: 17 }, actor(ROLE.ADMIN));
    expect(qb.orderBy).toHaveBeenCalledWith('l.created_at', 'DESC');
    expect(qb.take).toHaveBeenCalledWith(17);
  });

  it('query 解析把超限 limit 收敛到 200，负数/非整数 → 42201', () => {
    expect(parseLogQuery({ limit: '9999' }).limit).toBe(LOG_LIMIT_MAX);
    expect(parseLogQuery({ limit: '' }).limit).toBe(LOG_LIMIT_MAX);
    expect(() => parseLogQuery({ limit: '-1' })).toThrow(BizException);
    expect(() => parseLogQuery({ limit: '1.5' })).toThrow(BizException);
  });

  it('非法 userId / 日期 → 42201', () => {
    expect(() => parseLogQuery({ userId: '0' })).toThrow(BizException);
    expect(() => parseLogQuery({ from: '2026-13-01' })).toThrow(BizException);
  });

  it('detail(JSON) 由实体原样承载，不做裁剪', async () => {
    const detail = { phoneMask: '138****0000', note: 'plain text visible to authorized roles' };
    const { service, qb } = setup();
    qb.getMany.mockResolvedValue([{ id: 1, detail }]);
    const rows = await service.list(baseQuery, actor(ROLE.ADMIN));
    expect(rows[0]?.detail).toEqual(detail);
  });
});
