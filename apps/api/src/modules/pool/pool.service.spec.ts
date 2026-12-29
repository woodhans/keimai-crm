/** 公共池增强单测：无标签客户不报错；最近系统标签置顶由 SQL 排序 + 首条映射保证。 */

import { describe, expect, it, vi } from 'vitest';
import { PoolService } from './pool.service';

describe('公共池查询增强', () => {
  it('owner_id IS NULL 查询 + 最近系统标签映射', async () => {
    const customerRows = [
      {
        id: 1,
        name: 'A',
        phoneMask: '138****0001',
        phoneEnc: Buffer.from('cipher-1'),
        poolStatus: 'RETURNED',
        poolReturnSeq: 2,
      },
      {
        id: 2,
        name: 'B',
        phoneMask: '138****0002',
        phoneEnc: Buffer.from('cipher-2'),
        poolStatus: 'PENDING',
        poolReturnSeq: 0,
      },
    ];
    const tagRows = [
      {
        customerId: 1,
        content: '张三没有打通',
        createdAt: new Date('2026-11-20T10:00:00+08:00'),
      },
    ];
    const customers = {
      find: vi.fn().mockResolvedValue(customerRows),
    };
    const tags = {
      createQueryBuilder: vi.fn(() => ({
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue(tagRows),
      })),
    };
    const aes = { decrypt: vi.fn((v: string) => (v === 'cipher-1' ? '13812340001' : '13812340002')) };
    const service = new PoolService(customers as never, tags as never, aes as never);
    const result = await service.list();

    expect(customers.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: expect.anything() } }),
    );
    expect(result).toHaveLength(2);
    expect(result[0]?.latestSystemTagContent).toBe('张三没有打通');
    expect(result[0]?.returned).toBe(true);
    expect(result[1]?.latestSystemTagContent).toBeNull();
  });

  it('CH-59：phoneMask/phones/phonePlain/phonePlainList 四字段全明文，无星号', async () => {
    const customers = {
      find: vi.fn().mockResolvedValue([
        {
          id: 7,
          name: '明文客户',
          phoneMask: '138****5678',
          phoneEnc: Buffer.from('cipher-plain'),
          poolStatus: 'PENDING',
          poolReturnSeq: 0,
        },
      ]),
    };
    const tags = { createQueryBuilder: vi.fn(() => ({ where: vi.fn().mockReturnThis(), orderBy: vi.fn().mockReturnThis(), getMany: vi.fn().mockResolvedValue([]) })) };
    const aes = { decrypt: vi.fn().mockReturnValue('13812345678;13900005678') };
    const service = new PoolService(customers as never, tags as never, aes as never);
    const result = await service.list(200, {}, { id: 1, role: 'ADMIN', account: 'admin', supervisorId: null, tokenId: 't' } as never);
    expect(result[0]).toMatchObject({
      phoneMask: '13812345678;13900005678',
      phones: ['13812345678', '13900005678'],
      phonePlain: '13812345678;13900005678',
      phonePlainList: ['13812345678', '13900005678'],
    });
    expect(JSON.stringify(result[0])).not.toContain('*');
  });
});
