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
  listRows?: Row[];
  poolRows?: Row[];
}): {
  service: CustomerService;
  customers: {
    findOne: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  logs: { find: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
  users: { find: ReturnType<typeof vi.fn>; findOne: ReturnType<typeof vi.fn> };
  whereClauses: string[];
  setCalls: unknown[];
  updateCalls: Array<{ id: number; value: Row }>;
} {
  const whereClauses = overrides.whereClauses ?? [];
  const setCalls: unknown[] = [];
  const updateCalls: Array<{ id: number; value: Row }> = [];
  const logs = {
    save: vi.fn().mockResolvedValue({}),
    find: vi.fn().mockResolvedValue([]),
  };
  const qb = {
    select: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn().mockResolvedValue([
      overrides.listRows ?? [],
      (overrides.listRows ?? []).length,
    ]),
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
    update: vi.fn((id: number, value: Row) => {
      updateCalls.push({ id, value });
      return Promise.resolve({ affected: 1 });
    }),
    createQueryBuilder: vi.fn(() => qb),
    find: vi.fn().mockResolvedValue([]),
    findAndCount: vi.fn().mockResolvedValue([
      overrides.poolRows ?? [],
      (overrides.poolRows ?? []).length,
    ]),
  };
  const users = { find: vi.fn().mockResolvedValue([]), findOne: vi.fn().mockResolvedValue(null) };
  const service = new CustomerService(
    customers as never,
    logs as never,
    {} as never,
    { decrypt: vi.fn(() => '13812342337'), encrypt: vi.fn((p: string) => `cipher-${p}`) } as never,
    { blindIndex: vi.fn((p: string) => `hash-${p}`) } as never,
    { publish: vi.fn().mockResolvedValue(undefined) } as never,
    users as never,
  );
  return { service, customers, logs, users, whereClauses, setCalls, updateCalls };
}

describe('客户详情明文手机号（所有角色可见）且必记日志', () => {
  const baseRow: Row = {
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
  const rowOf = (ownerId: number | null): Row => ({ ...baseRow, ownerId });

  it('ADMIN 看任意客户都拿到明文且写一条审计', async () => {
    const { service, logs } = makeService({ findOne: () => Promise.resolve(rowOf(999)) });
    const detail = await service.detail(1, ROLE.ADMIN, 9);
    expect(detail.phonePlain).toBe('13812342337');
    expect(logs.save).toHaveBeenCalledTimes(1);
    expect(logs.save.mock.calls[0]?.[0]).toMatchObject({
      action: 'CUSTOMER_READ_PLAIN_PHONE',
      userId: 9,
    });
  });

  it('SALES 看公共池客户（ownerId=null）拿到明文', async () => {
    const { service, logs } = makeService({ findOne: () => Promise.resolve(rowOf(null)) });
    const detail = await service.detail(1, ROLE.SALES, 9);
    expect(detail.phonePlain).toBe('13812342337');
    expect(logs.save).toHaveBeenCalledTimes(1);
  });

  it('SALES 看自己名下客户（ownerId=我）拿到明文', async () => {
    const { service } = makeService({ findOne: () => Promise.resolve(rowOf(9)) });
    const detail = await service.detail(1, ROLE.SALES, 9);
    expect(detail.phonePlain).toBe('13812342337');
  });

  it('SALES 看他人名下客户：明文同样可见（2026-12-18 口径），仍写审计', async () => {
    const { service, logs } = makeService({ findOne: () => Promise.resolve(rowOf(88)) });
    const detail = await service.detail(1, ROLE.SALES, 9);
    expect(detail.phonePlain).toBe('13812342337');
    expect(detail.name).toBe('张三');
    expect(logs.save).toHaveBeenCalledTimes(1);
  });

  it('SUPERVISOR 看他人名下客户也可见明文', async () => {
    const { service } = makeService({ findOne: () => Promise.resolve(rowOf(88)) });
    const detail = await service.detail(1, ROLE.SUPERVISOR, 9);
    expect(detail.phonePlain).toBe('13812342337');
  });

  it('SUPERVISOR 看公共池客户拿到明文', async () => {
    const { service } = makeService({ findOne: () => Promise.resolve(rowOf(null)) });
    const detail = await service.detail(1, ROLE.SUPERVISOR, 9);
    expect(detail.phonePlain).toBe('13812342337');
  });
});

describe('V2.2 按 name+company upsert 导入', () => {
  it('命中既有法定代表人+企业名称 → 全量覆盖导入字段，不新建', async () => {
    const save = vi.fn().mockResolvedValue({ id: 1 });
    const { service, updateCalls } = makeService({
      findOne: () => Promise.resolve({ id: 77, version: 3 }),
      save,
    });
    const result = await service.import(
      {
        importJobId: 'job-1',
        duplicatePolicy: 'SKIP',
        rows: [
          {
            name: '张三',
            company: '甲公司',
            phone: '13812342337;13912342338',
            industry: '包装家具',
            remark: '',
          } as never,
        ],
      },
      1,
    );
    expect(result.created).toBe(0);
    expect(result.updated).toBe(1);
    expect(result.duplicated).toBe(0);
    expect(result.customerIds).toEqual([77]);
    expect(save).not.toHaveBeenCalled();
    expect(updateCalls[0]).toMatchObject({ id: 77 });
    expect(updateCalls[0]?.value).toMatchObject({
      industry: '包装家具',
      phoneMask: '138****2337;139****2338',
      phoneHash: 'hash-13812342337',
      version: 3,
    });
  });

  it('未命中 → 新建客户', async () => {
    const save = vi.fn().mockResolvedValue({ id: 9 });
    const { service, updateCalls } = makeService({
      findOne: () => Promise.resolve(null),
      save,
    });
    const result = await service.import(
      {
        importJobId: 'job-2',
        duplicatePolicy: 'SKIP',
        rows: [{ name: '李四', company: '乙公司', phone: '13800010001', remark: '' } as never],
      },
      1,
    );
    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    expect(updateCalls).toHaveLength(0);
    expect(save).toHaveBeenCalledTimes(1);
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

  it('多手机号与更多电话整体规范化，所属行业按新模板落库', async () => {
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
            phone: '13501829955;15918721909',
            remark: '',
            company: '衡阳市弘湘产业更新发展有限责任公司',
            establishDate: '2024/5/20',
            registeredAddress: '湖南省衡阳市高新区华新大道11号C2栋306室',
            industry: '家具制造业',
            morePhones: '0734-8213379;13501973755',
          } as never,
        ],
      },
      1,
    );
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([]);
    expect(created[0]).toMatchObject({
      name: '肖高柱',
      phoneHash: 'hash-13501829955',
      phoneMask: '135****9955;159****1909',
      establishDate: '2024-05-20',
      registeredAddress: '湖南省衡阳市高新区华新大道11号C2栋306室',
      industry: '家具制造业',
      morePhones: '0734-8213379;13501973755',
    });
  });
});

describe('V2.2 管理员改手机号', () => {
  it('多号整体加密并写脱敏串，更多电话按「;」规范化', async () => {
    const { service, updateCalls, logs } = makeService({
      findOne: () => Promise.resolve({ id: 12, morePhones: '0734-1111111', version: 6 }),
    });
    const result = await service.updatePhones(
      12,
      {
        phone: '13812342337;13912342338',
        morePhones: '0734-8213379、13501973755',
      } as never,
      5,
    );
    expect(result).toMatchObject({
      customerId: 12,
      phoneMask: '138****2337;139****2338',
      morePhones: '0734-8213379;13501973755',
    });
    expect(updateCalls[0]?.value).toMatchObject({
      phoneHash: 'hash-13812342337',
      phoneMask: '138****2337;139****2338',
      version: 6,
    });
    expect(logs.save).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CUSTOMER_PHONES_UPDATED', userId: 5 }),
    );
  });

  it('无合法手机号时拒绝修改', async () => {
    const { service } = makeService({
      findOne: () => Promise.resolve({ id: 12, morePhones: null, version: 0 }),
    });
    await expect(
      service.updatePhones(12, { phone: '0734-8213379' } as never, 5),
    ).rejects.toMatchObject({ code: ERROR_CODE.VALIDATION_FAILED });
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

describe('CH-48 客户资料列表明文手机号', () => {
  const listRow: Row = {
    id: 9647,
    name: '张富',
    company: '祁东县行间汽车店',
    phoneEnc: Buffer.from('cipher'),
    phoneMask: '151****7047',
    registeredAddress: '湖南省衡阳市',
    industry: '汽车服务',
    ownerId: null,
    poolStatus: 'PENDING',
    status: 'PENDING',
    version: 0,
  };
  const scope = { scope: 'ALL', ownerId: null, sql: '1 = 1' } as never;

  it('带登录态调用时下发明文手机号并写一条批量审计', async () => {
    const { service, logs } = makeService({ listRows: [listRow] });
    const result = await service.list(scope, { page: 1, pageSize: 20 }, { id: 9, role: ROLE.ADMIN });
    expect(result).toMatchObject({
      total: 1,
      items: [
        {
          id: 9647,
          company: '祁东县行间汽车店',
          phonePlain: '13812342337',
          phonePlainList: ['13812342337'],
          // CH-59：兼容字段也直接给明文，绝不残留 ****
          phoneMask: '13812342337',
          phones: ['13812342337'],
        },
      ],
    });
    expect(logs.save).toHaveBeenCalledTimes(1);
    expect(logs.save.mock.calls[0]?.[0]).toMatchObject({
      action: 'CUSTOMER_LIST_PLAIN_PHONE',
      userId: 9,
      detail: { count: 1, page: 1, pageSize: 20 },
    });
  });

  it('不带登录态（公共池兼容路径）不下发明文、不写明文审计', async () => {
    const { service, logs } = makeService({ listRows: [listRow] });
    const result = await service.list(scope, { page: 1, pageSize: 20 });
    expect(result).toMatchObject({ items: [{ phoneMask: '151****7047' }] });
    expect((result as unknown as { items: Row[] }).items[0]?.phonePlain).toBeUndefined();
    expect(logs.save).not.toHaveBeenCalled();
  });
});

describe('CH-54 公共池列表明文手机号与公司名称', () => {
  const poolRow: Row = {
    id: 9648,
    name: '李三',
    company: '衡阳汽修有限公司',
    phoneEnc: Buffer.from('cipher'),
    phoneMask: '151****7047',
    registeredAddress: '湖南省衡阳市',
    industry: '汽修服务',
    ownerId: null,
    poolStatus: 'PENDING',
    status: 'PENDING',
    version: 0,
  };

  it('带登录态下发明文手机号与公司名称，并写批量审计', async () => {
    const { service, logs } = makeService({ poolRows: [poolRow] });
    const result = await service.pool(
      { page: 1, pageSize: 20 },
      { id: 4, role: ROLE.SALES },
    );
    expect(result).toMatchObject({
      total: 1,
      items: [
        {
          id: 9648,
          company: '衡阳汽修有限公司',
          phonePlain: '13812342337',
          phonePlainList: ['13812342337'],
          // CH-59：兼容字段也直接给明文，绝不残留 ****
          phoneMask: '13812342337',
          phones: ['13812342337'],
        },
      ],
    });
    expect(logs.save).toHaveBeenCalledTimes(1);
    expect(logs.save.mock.calls[0]?.[0]).toMatchObject({
      action: 'CUSTOMER_POOL_PLAIN_PHONE',
      userId: 4,
      detail: { count: 1, scope: 'POOL' },
    });
  });

  it('不带登录态（兼容调用）不下发明文、不写审计', async () => {
    const { service, logs } = makeService({ poolRows: [poolRow] });
    const result = await service.pool({ page: 1, pageSize: 20 });
    expect((result as unknown as { items: Row[] }).items[0]?.phonePlain).toBeUndefined();
    expect(logs.save).not.toHaveBeenCalled();
  });
});

describe('CH-51 所属行业去重列表', () => {
  it('返回 DISTINCT 去重后的非空行业并按升序排列', async () => {
    const { service } = makeService({});
    const getRawMany = vi.fn().mockResolvedValue([
      { industry: '汽修服务' },
      { industry: '汽车服务' },
    ]);
    const qb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      getRawMany,
    };
    (service as unknown as { customers: { createQueryBuilder: () => unknown } }).customers.createQueryBuilder =
      () => qb;
    const result = await service.industries();
    expect(result.items).toEqual(['汽修服务', '汽车服务']);
    expect(qb.select).toHaveBeenCalledWith('DISTINCT c.industry', 'industry');
    expect(qb.where).toHaveBeenCalledWith(
      'c.industry IS NOT NULL AND TRIM(c.industry) <> :empty',
      { empty: '' },
    );
  });
});

describe('CH-57 / CH-59 客户详情备注编辑（无字数上限）', () => {
  it('更新备注并写审计，长文本不截断', async () => {
    const { service, customers, logs } = makeService({});
    customers.findOne = vi.fn().mockResolvedValue({ id: 12 });
    customers.update = vi.fn().mockResolvedValue(undefined);

    const res = await service.updateRemark(12, '  已联系，意向较强  ', 4);
    expect(res).toEqual({ customerId: 12, remark: '已联系，意向较强' });
    expect(customers.update).toHaveBeenCalledWith(12, { remark: '已联系，意向较强' });
    expect(logs.save).toHaveBeenCalledTimes(1);

    const long = '备注'.repeat(1000);
    await service.updateRemark(12, long, 4);
    expect(customers.update).toHaveBeenLastCalledWith(12, { remark: long });
  });

  it('客户不存在返回 40401', async () => {
    const { service, customers } = makeService({});
    customers.findOne = vi.fn().mockResolvedValue(null);
    await expect(service.updateRemark(999, 'note', 4)).rejects.toMatchObject({ code: 40401 });
  });
});

describe('CH-71 客户归属路径与业务员筛选权限守卫', () => {
  const baseRow: Row = {
    id: 7001,
    name: '路径客户',
    phoneEnc: Buffer.from('cipher'),
    phoneHash: 'h',
    phoneMask: '138****2337',
    ownerId: 4,
    ownerName: '李四',
    poolStatus: 'ASSIGNED',
    status: 'ASSIGNED',
    version: 1,
    wechatId: null,
    remark: '',
    company: null,
    title: null,
    source: null,
  };

  it('归属路径：张三 → 回流公共池 → 李四，显示「张三-李四」', async () => {
    const { service, logs, users } = makeService({ listRows: [baseRow] });
    (logs as unknown as { find: ReturnType<typeof vi.fn> }).find = vi.fn().mockResolvedValue([
      { bizId: 7001, action: 'CUSTOMER_CLAIMED', userId: 10, detail: null },
      { bizId: 7001, action: 'CUSTOMER_RECYCLED', userId: 10, detail: null },
      { bizId: 7001, action: 'CUSTOMER_ASSIGNED', userId: 1, detail: { assigneeId: 4 } },
    ]);
    (users as unknown as { find: ReturnType<typeof vi.fn> }).find = vi.fn().mockResolvedValue([
      { id: 10, name: '张三' },
      { id: 4, name: '李四' },
    ]);
    const result = await service.list(
      { sql: '1=1', ownerId: 1 } as never,
      { page: 1, pageSize: 20 },
      { id: 1, role: ROLE.ADMIN },
    );
    expect((result as unknown as { items: Array<{ ownerPath?: string }> }).items[0]?.ownerPath)
      .toBe('张三-李四');
  });

  it('主管只能筛所辖业务员，管理员可筛任意，业务员只能筛本人', async () => {
    const { service, users, whereClauses } = makeService({ listRows: [] });
    (users as unknown as { findOne: ReturnType<typeof vi.fn> }).findOne = vi.fn()
      .mockResolvedValueOnce({ id: 4 })
      .mockResolvedValueOnce(null);
    const scope = { sql: '1=1', ownerId: 1 } as never;
    await expect(service.list(scope, { ownerFilterId: 4 }, { id: 11, role: ROLE.SUPERVISOR }))
      .resolves.toBeDefined();
    expect(whereClauses).toContain('c.owner_id = :ownerId');
    await expect(service.list(scope, { ownerFilterId: 99 }, { id: 11, role: ROLE.SUPERVISOR }))
      .rejects.toMatchObject({ code: 40302 });
    await expect(service.list(scope, { ownerFilterId: 99 }, { id: 1, role: ROLE.ADMIN }))
      .resolves.toBeDefined();
    await expect(service.list(scope, { ownerFilterId: 4 }, { id: 4, role: ROLE.SALES }))
      .resolves.toBeDefined();
    await expect(service.list(scope, { ownerFilterId: 5 }, { id: 4, role: ROLE.SALES }))
      .rejects.toMatchObject({ code: 40302 });
  });
});

describe('CH-73 标记客户业务状态', () => {
  it('更新 status 并写审计，客户不存在返回 40401', async () => {
    const { service, customers, updateCalls, logs } = makeService({});
    customers.findOne = vi.fn().mockResolvedValue({ id: 12 });
    await service.updateStatus(12, 'CONFIRMED', 4);
    expect(updateCalls).toContainEqual({ id: 12, value: { status: 'CONFIRMED' } });
    expect(logs.save).toHaveBeenCalledTimes(1);

    customers.findOne = vi.fn().mockResolvedValue(null);
    await expect(service.updateStatus(999, 'PASSED', 4)).rejects.toMatchObject({ code: 40401 });
  });
});
