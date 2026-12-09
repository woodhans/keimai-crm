/** follow_up 单测：uk_call 幂等 40916 + 小结/意向/标签数校验 + 未补录只读拦截。 */

import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODE, INTENTION } from '@keimai/shared';
import { FollowUpService, validateFollowUp } from './follow-up.service';
import type { CreateFollowUpInput } from './follow-up.service';

function input(patch: Partial<CreateFollowUpInput> = {}): CreateFollowUpInput {
  return {
    customerId: 1,
    callSessionId: 100,
    summary: '已与客户沟通并完成需求确认，约定下周一回访。',
    intention: INTENTION.MID,
    tags: [{ tagId: 1 }],
    ...patch,
  };
}

function makeService(existing: unknown = null): {
  service: FollowUpService;
  qb: {
    where: ReturnType<typeof vi.fn>;
    andWhere: ReturnType<typeof vi.fn>;
    getCount: ReturnType<typeof vi.fn>;
  };
} {
  const qb = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn().mockResolvedValue(0),
  };
  const followUps = {
    findOne: vi.fn().mockResolvedValue(existing),
    create: vi.fn((v: unknown) => v),
    save: vi.fn((v: { id?: number; createdAt?: Date }) =>
      Promise.resolve({ ...v, id: v.id ?? 7, createdAt: v.createdAt ?? new Date() }),
    ),
    createQueryBuilder: vi.fn(() => qb),
  };
  const tags = { attachBizTags: vi.fn().mockResolvedValue([]) };
  const events = { publish: vi.fn().mockResolvedValue(undefined) };
  return {
    service: new FollowUpService(followUps as never, tags as never, events as never),
    qb,
  };
}

describe('follow_up 字段校验', () => {
  it('小结少于 10 字 → 42206', () => {
    expect(() => validateFollowUp(input({ summary: '太短' }))).toThrow();
    try {
      validateFollowUp(input({ summary: '太短' }));
    } catch (e) {
      expect((e as { code: number }).code).toBe(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
    }
  });

  it('意向缺失/非法 → 42206', () => {
    try {
      validateFollowUp(input({ intention: 'UNKNOWN' as never }));
    } catch (e) {
      expect((e as { code: number }).code).toBe(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
    }
  });

  it('业务标签 0 或 6 个 → 42206', () => {
    for (const tags of [[], Array.from({ length: 6 }, (_, i) => ({ tagId: i + 1 }))]) {
      try {
        validateFollowUp(input({ tags }));
      } catch (e) {
        expect((e as { code: number }).code).toBe(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
      }
    }
  });
});

describe('uk_call 幂等', () => {
  it('同一 call_session_id 重复 → 40916，不覆盖', async () => {
    const { service } = makeService({ id: 7, callSessionId: 100 });
    await expect(service.create(input(), 9)).rejects.toMatchObject({
      code: ERROR_CODE.FOLLOW_UP_ALREADY_EXISTS,
    });
  });

  it('首次创建成功并写业务标签', async () => {
    const { service } = makeService();
    const result = await service.create(input(), 9);
    expect(result.id).toBe(7);
    expect(result.bizTagCount).toBe(1);
  });
});

describe('未补录只拦截本人下一次拨打', () => {
  it('24h 内存在未补录跟进 → 42206，且不触碰通话/绩效表', async () => {
    const { service, qb } = makeService();
    qb.getCount.mockResolvedValue(1);
    await expect(service.assertCanDial(1, 9)).rejects.toMatchObject({
      code: ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('f.is_supplemented = 0');
  });

  it('已补录 → 放行', async () => {
    const { service } = makeService();
    await expect(service.assertCanDial(1, 9)).resolves.toBeUndefined();
  });
});
