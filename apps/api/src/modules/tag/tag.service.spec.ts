/** 系统标签写拒绝单测（42204）+ 业务标签数 1~5 校验。 */

import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODE } from '@keimai/shared';
import { TagService } from './tag.service';

function makeService(): TagService {
  return new TagService(
    { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), save: vi.fn() } as never,
    { find: vi.fn(), findOne: vi.fn(), create: vi.fn(), save: vi.fn() } as never,
    {
      find: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((v: unknown) => v),
      save: vi.fn((v: unknown) => Promise.resolve(v)),
    } as never,
  );
}

describe('系统标签结构级只读', () => {
  it('任何写请求抛 42204 SYSTEM_TAG_IMMUTABLE', async () => {
    const service = makeService();
    await expect(service.writeSystemTagRejected()).rejects.toMatchObject({
      code: ERROR_CODE.SYSTEM_TAG_IMMUTABLE,
    });
  });
});

describe('业务标签数量校验', () => {
  it('0 个抛 42204（BIZ_TAG_INVALID）', async () => {
    await expect(makeService().attachBizTags(1, [], 9)).rejects.toMatchObject({
      code: ERROR_CODE.BIZ_TAG_INVALID,
    });
  });

  it('6 个抛 BIZ_TAG_INVALID', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ tagId: i + 1 }));
    await expect(makeService().attachBizTags(1, six, 9)).rejects.toMatchObject({
      code: ERROR_CODE.BIZ_TAG_INVALID,
    });
  });
});
