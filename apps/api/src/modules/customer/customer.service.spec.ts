/** 客户服务关键单测：明文仅 ADMIN 且留痕 / phone_hash 查重 / 抢领并发幂等。 */

import { describe, expect, it, vi } from 'vitest';
import { ERROR_CODE, ROLE, type CustomerClaimRequest } from '@keimai/shared';
import { CustomerService } from './customer.service';

type Row = Record<string, unknown>;

function makeService(overrides: {
  findOne?: (options: unknown) => Promise<Row | null>;
  save?: (entity: unknown) => Promise<Row>;
  create?: (value: Row) => Row;
  buildExecute?: () => Promise<{ affected?: number }>;
  whereClauses?: string[];
}): {
  service: CustomerService;
  logs: { save: ReturnType<typeof vi.fn> };
  whereClauses: string[];
  setCalls: unknown[];
} {
  const whereClauses = overrides.whereClauses ?? [];
  const setCalls: unknown[] = [];
  const logs = { save: vi.fn().mockResolvedValue({}) };
  const qb = {
    update: vi.fn().mockReturnThis(),
    set: vi.fn((value: unknown) => {
      setCalls.push(value);
      return qb;
    }),
    where: vi.fn((sql: string) => {
      whereClauses.push(sql);
      return qb;
    }),
    andWhere: vi.fn((sql: string) => {
      whereClauses.push(sql);
      return qb;
    }),
    execute: vi.fn(() =>
      overrides.buildExecute ? overrides.buildExecute() : Promise.resolve({ affected: 1 }),
    ),
  };
  const customers = {
    findOne: vi.fn((options: unknown) => overrides.findOne?.(options) ?? Promise.resolve(null)),
    save: vi.fn((entity: unknown) => overrides.save?.(entity) ?? Promise.resolve(entity as Row)),
    create: vi.fn((value: Row) => overrides.create?.(value) ?? value),
    createQueryBuilder: vi.fn(() => qb),
    find: vi.fn().mockResolvedValue([]),
  };
  const service = new CustomerService(
    customers as never,
    logs as never,
    {} as never,
    { decrypt: vi.fn(() => '13812342337'), encrypt: vi.fn((p: string) => `cipher-${p}`) } as never,
    { blindIndex: vi.fn((p: string) => `hash-${p}`) } as never,
    { publish: vi.fn().mockResolvedValue(undefined) } as never,
    { find: vi.fn().mockResolvedValue([]) } as never,
  );
  return { service, logs, whereClauses, setCalls };
}

describe('明文手机号仅 ADMIN 且必记日志', () => {
  const row: Row = {
    id: 1,
    name: '张三',
    phoneEnc: Buffer.from('cipher'),
    phoneHash: 'h',
    phoneMask: '138****2337',
    ownerId: null,
    poolStatus: 'PENDING',
    status: 'PENDING',
    version: 0,
    wechatId: null,
    remark: '',
    company: null,
    title: null,
    source: null,
  };

  it('ADMIN 拿到明文且写一条审计', async () => {
    const { service, logs } = makeService({ findOne: () => Promise.resolve(row) });
    const detail = await service.detail(1, ROLE.ADMIN, 9);
    expect(detail.phonePlain).toBe('13812342337');
    expect(logs.save).toHaveBeenCalledTimes(1);
    expect(logs.save.mock.calls[0]?.[0]).toMatchObject({
      action: 'CUSTOMER_READ_PLAIN_PHONE',
      userId: 9,
    });
  });

  it('SALES 明文为 null，但仍写审计（拒绝也留痕）', async () => {
    const { service, logs } = makeService({ findOne: () => Promise.resolve(row) });
    const detail = await service.detail(1, ROLE.SALES, 9);
    expect(detail.phonePlain).toBeNull();
    expect(logs.save).toHaveBeenCalledTimes(1);
  });

  it('SUPERVISOR 不穿透明文', async () => {
    const { service } = makeService({ findOne: () => Promise.resolve(row) });
    const detail = await service.detail(1, ROLE.SUPERVISOR, 9);
    expect(detail.phonePlain).toBeNull();
  });
});

describe('phone_hash 唯一查重', () => {
  it('命中既有盲索引 → 跳过且不建新客户', async () => {
    const { service } = makeService({
      findOne: () => Promise.resolve({ id: 77 }),
    });
    const result = await service.import(
      {
        importJobId: 'job-1',
        duplicatePolicy: 'SKIP',
        rows: [{ name: '张三', phone: '13812342337', remark: '', phoneMask: '' } as never],
      },
      1,
    );
    expect(result.created).toBe(0);
    expect(result.duplicated).toBe(1);
    expect(result.customerIds).toEqual([]);
  });

  it('REJECT 策略抛 40903', async () => {
    const { service } = makeService({ findOne: () => Promise.resolve({ id: 77 }) });
    await expect(
      service.import(
        {
          importJobId: 'job-2',
          duplicatePolicy: 'REJECT',
          rows: [{ name: '张三', phone: '13812342337', remark: '' } as never],
        },
        1,
      ),
    ).rejects.toMatchObject({ code: ERROR_CODE.DUPLICATE_PHONE_IMPORT_SKIPPED });
  });
});

describe('企查查模板导入（逐行校验，不整批拒绝）', () => {
  it('姓名为空 / 手机号非法 → 记 failed 且不落库', async () => {
    const save = vi.fn().mockResolvedValue({ id: 1 });
    const { service } = makeService({
      findOne: () => Promise.resolve(null),
      save,
    });
    const result = await service.import(
      {
        importJobId: 'job-3',
        duplicatePolicy: 'SKIP',
        rows: [
          { name: '   ', phone: '13800010001', remark: '' } as never,
          { name: '李四', phone: '0734-88881234', remark: '' } as never,
        ],
      },
      1,
    );
    expect(result.created).toBe(0);
    expect(result.failed).toHaveLength(2);
    expect(result.failed[0]).toMatchObject({
      rowIndex: 0,
      code: ERROR_CODE.VALIDATION_FAILED,
      reason: '法定代表人为空',
    });
    expect(result.failed[1]).toMatchObject({ rowIndex: 1, reason: '有效手机号格式非法' });
    expect(save).not.toHaveBeenCalled();
  });

  it('脏格式手机号被规范化，工商四列按规范化结果落库', async () => {
    const created: Row[] = [];
    const { service } = makeService({
      findOne: () => Promise.resolve(null),
      create: (value: Row) => {
        created.push(value);
        return value;
      },
      save: () => Promise.resolve({ id: 9 }),
    });
    const result = await service.import(
      {
        importJobId: 'job-4',
        duplicatePolicy: 'SKIP',
        rows: [
          {
            name: ' 肖高柱 ',
            phone: '+86 181-7340-3798',
            remark: '',
            company: '衡阳市弘湘产业更新发展有限责任公司',
            establishDate: '2024/5/20',
            registeredAddress: '湖南省衡阳市高新区华新大道11号C2栋306室',
            registeredZip: '421001',
            morePhones: '-',
          } as never,
        ],
      },
      1,
    );
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([]);
    expect(created[0]).toMatchObject({
      name: '肖高柱',
      phoneHash: 'hash-18173403798',
      establishDate: '2024-05-20',
      registeredAddress: '湖南省衡阳市高新区华新大道11号C2栋306室',
      registeredZip: '421001',
      morePhones: null,
    });
  });
});

describe('抢领并发幂等（内存模拟 100 并发仅 1 成功）', () => {
  it('条件更新语句含 owner_id IS NULL 与 version', async () => {
    const { service, whereClauses } = makeService({
      findOne: () => Promise.resolve({ id: 5, lastReturnedAt: null, lastReturnFromSalesId: null }),
    });
    await service.claim(5, { version: 0 } as CustomerClaimRequest, 42);
    expect(whereClauses.join(' ')).toContain('owner_id IS NULL');
    expect(whereClauses.join(' ')).toContain('version = :version');
  });

  it('100 并发仅一个 affected=1，其余 40910', async () => {
    let owner: number | null = null;
    let version = 0;
    const { service } = makeService({
      findOne: () => Promise.resolve({ id: 5, lastReturnedAt: null, lastReturnFromSalesId: null }),
      buildExecute: async () => {
        // 模拟数据库原子条件更新：无锁的单线程检查点等价于 WHERE owner_id IS NULL
        if (owner !== null) return { affected: 0 };
        owner = 42;
        version += 1;
        await Promise.resolve();
        return { affected: 1 };
      },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, i) => service.claim(5, { version: 0 }, 42 + i)),
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const conflicts = results.filter(
      (r) =>
        r.status === 'rejected' &&
        (r.reason as { code?: number }).code === ERROR_CODE.CLAIM_CONFLICT,
    ).length;
    expect(ok).toBe(1);
    expect(conflicts).toBe(99);
    expect(version).toBe(1);
  });
});

describe('CH-28 回收必须把状态重置为 PENDING', () => {
  it('recycle 的 UPDATE SET 包含 status=PENDING', async () => {
    const { service, setCalls } = makeService({});
    await service.recycle(7, { version: 3 }, 9);
    expect(setCalls.length).toBe(1);
    expect(setCalls[0]).toMatchObject({ status: 'PENDING', ownerId: null, poolStatus: 'RETURNED' });
  });

  it('轨迹对 createdAt 为 NULL 的历史日志不抛错', async () => {
    const { service } = makeService({});
    // find 返回一条 createdAt=null 的历史日志（模拟旧数据）
    const logsFind = vi.fn().mockResolvedValue([
      { target: 'customer', action: 'CUSTOMER_IMPORTED', userId: 1, detail: { customerId: 7 }, createdAt: null },
    ]);
    // 覆盖注入的 logs.find（makeService 里 logs 只有 save）
    (service as unknown as { logs: { find: typeof logsFind } }).logs.find = logsFind;
    const result = await service.trajectory(7);
    expect(result).toHaveLength(1);
    expect(result[0]?.at).toBe('');
  });
});
