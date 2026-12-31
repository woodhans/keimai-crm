/**
 * 通话判定单测：29/30/31 临界、IVR/网络异常排除、低置信度不入绩效、
 * dedup 幂等（服务层）、40914 快照不一致（纯比对函数）。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  CONFIDENCE,
  ERROR_CODE,
  QUEUE_TYPE,
  REVIEW_STATUS,
  THRESHOLD_LEVEL,
  type CallReportRequest,
} from '@keimai/shared';
import { belongMonthOf, isExcludedFromRate, judgeCall } from './call-judge.domain';
import { CallReportService, snapshotMatches, toCallSessionListItem } from './call-report.service';
import { assertAppVersion, compareVersion } from './call.dto';
import { BizException } from '../../common/filters/biz.exception';
import { CallSessionEntity, CallTokenLedgerEntity } from './call.entity';

const dedupKey = '25ba374134b2becb3cb1b9d7960af7be536c2e6bb18120a24bc3b92abbed7c69';

function baseInput(patch: Record<string, unknown> = {}) {
  return {
    durationSec: 30,
    thresholdSnapshotSec: 30,
    queueType: QUEUE_TYPE.NORMAL,
    confidence: CONFIDENCE.HIGH,
    reviewStatus: REVIEW_STATUS.NONE,
    ownershipValid: true,
    ...patch,
  };
}

describe('29/30/31 临界判定', () => {
  it('29 < 30 → 无效', () => {
    const result = judgeCall(baseInput({ durationSec: 29 }));
    expect(result.isValid).toBe(false);
    expect(result.isCountedPerformance).toBe(0);
    expect(result.reasonCode).toBe('BELOW_THRESHOLD');
  });

  it('30 == 30 → 有效（边界包含）', () => {
    const result = judgeCall(baseInput({ durationSec: 30 }));
    expect(result.isValid).toBe(true);
    expect(result.isCountedPerformance).toBe(1);
    expect(result.reasonCode).toBeNull();
  });

  it('31 > 30 → 有效', () => {
    expect(judgeCall(baseInput({ durationSec: 31 })).isValid).toBe(true);
  });

  it('改阈值后历史快照仍用签发值判定，不被新配置改写', () => {
    // 签发时阈值 60，当前全局阈值已改成 10：29 秒按快照仍无效。
    expect(judgeCall(baseInput({ durationSec: 29, thresholdSnapshotSec: 60 })).isValid).toBe(false);
    expect(judgeCall(baseInput({ durationSec: 60, thresholdSnapshotSec: 60 })).isValid).toBe(true);
  });
});

describe('队列排除与置信度', () => {
  it('VOICEMAIL_IVR(EXCLUDED) 不进有效分子/分母', () => {
    const result = judgeCall(baseInput({ durationSec: 600, queueType: QUEUE_TYPE.EXCLUDED }));
    expect(isExcludedFromRate(QUEUE_TYPE.EXCLUDED)).toBe(true);
    expect(result.isValid).toBe(false);
    expect(result.isCountedPerformance).toBe(0);
    expect(result.reasonCode).toBe('VOICEMAIL_IVR');
  });

  it('NETWORK_ERROR(EXCEPTION) 不进有效分子/分母', () => {
    const result = judgeCall(baseInput({ durationSec: 600, queueType: QUEUE_TYPE.EXCEPTION }));
    expect(result.isValid).toBe(false);
    expect(result.isCountedPerformance).toBe(0);
    expect(result.reasonCode).toBe('NETWORK_ERROR');
  });

  it('低置信度 / 待复核：有效但暂不计绩效', () => {
    const result = judgeCall(baseInput({ confidence: CONFIDENCE.LOW }));
    expect(result.isValid).toBe(true);
    expect(result.isCountedPerformance).toBe(0);
    expect(result.reasonCode).toBe('LOW_CONFIDENCE');
  });

  it('未接一律无效；CH-65 归属不再拦截有效判定', () => {
    expect(judgeCall(baseInput({ missed: true })).isValid).toBe(false);
    const publicPoolCall = judgeCall(baseInput({ ownershipValid: false, durationSec: 56 }));
    expect(publicPoolCall.isValid).toBe(true);
    expect(publicPoolCall.isCountedPerformance).toBe(1);
    expect(publicPoolCall.reasonCode).toBeNull();
  });
});

describe('快照权威复核 40914', () => {
  const issuedAt = '2026-01-01T00:00:00.000Z';
  const token = {
    thresholdSnapshotSec: 30,
    thresholdLevel: THRESHOLD_LEVEL.L2,
    issuedAt: new Date(issuedAt),
  } as CallTokenLedgerEntity;
  const report = {
    thresholdSnapshotSec: 30,
    thresholdLevel: THRESHOLD_LEVEL.L2,
    thresholdIssuedAt: issuedAt,
  } as CallReportRequest;

  it('逐字一致 → 通过', () => {
    expect(snapshotMatches(report, token)).toBe(true);
  });

  it('秒数被改为 29 → 不一致', () => {
    expect(snapshotMatches({ ...report, thresholdSnapshotSec: 29 }, token)).toBe(false);
  });

  it('级别被改为 L3 → 不一致', () => {
    expect(snapshotMatches({ ...report, thresholdLevel: THRESHOLD_LEVEL.L3 }, token)).toBe(false);
  });

  it('签发时刻被篡改 → 不一致', () => {
    expect(
      snapshotMatches({ ...report, thresholdIssuedAt: '2026-01-01T00:00:01.000Z' }, token),
    ).toBe(false);
  });

  it('毫秒尾随零被裁剪仍一致（.800Z ↔ .8Z）', () => {
    const token800 = {
      ...token,
      issuedAt: new Date('2026-01-01T00:00:00.800Z'),
    } as CallTokenLedgerEntity;
    expect(
      snapshotMatches(
        { ...report, thresholdIssuedAt: '2026-01-01T00:00:00.8Z' },
        token800,
      ),
    ).toBe(true);
  });

  it('时区写法变化仍一致（Z ↔ +00:00）', () => {
    expect(
      snapshotMatches(
        { ...report, thresholdIssuedAt: '2026-01-01T08:00:00+08:00' },
        token,
      ),
    ).toBe(true);
  });

  it('非法时间串 → 不一致', () => {
    expect(
      snapshotMatches({ ...report, thresholdIssuedAt: 'not-a-date' }, token),
    ).toBe(false);
  });
});

describe('dedup 幂等（服务层）', () => {
  function makeService(existing: CallSessionEntity | null) {
    const sessions = {
      findOne: vi.fn().mockResolvedValue(existing),
      create: vi.fn((v: unknown) => v),
      save: vi.fn(),
    };
    const tokens = { findOne: vi.fn(), save: vi.fn() };
    const customers = { count: vi.fn(), find: vi.fn().mockResolvedValue([]) };
    const users = { find: vi.fn().mockResolvedValue([]) };
    const aes = { encrypt: vi.fn((v: string) => `enc:${v}`), decrypt: vi.fn((v: string) => v) };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    return {
      service: new CallReportService(
        tokens as never,
        sessions as never,
        customers as never,
        users as never,
        aes as never,
        blind as never,
      ),
      sessions,
      tokens,
      users,
    };
  }

  const duplicate = {
    id: 55,
    isValid: 1,
    thresholdSnapshotSec: 30,
    thresholdLevel: THRESHOLD_LEVEL.L2,
    belongMonth: '2026-01',
    dedupKey,
  } as CallSessionEntity;

  it('dedup_key 命中直接返回既有记录，isDuplicate=true 且不再写库', async () => {
    const { service, sessions, tokens } = makeService(duplicate);
    const result = await service.report(
      { dedupKey } as CallReportRequest,
      {
        id: 1,
        role: 'SALES',
      } as never,
    );
    expect(result).toMatchObject({ callSessionId: 55, isValid: true, isDuplicate: true });
    expect(sessions.save).not.toHaveBeenCalled();
    expect(tokens.findOne).not.toHaveBeenCalled();
  });
});

describe('版本门禁与归属月', () => {
  it('2.0.9 < 2.1.0 → 42207；2.1.0 / 2.1.1 通过', () => {
    expect(compareVersion('2.0.9', '2.1.0')).toBeLessThan(0);
    expect(() => assertAppVersion('2.0.9')).toThrow(BizException);
    expect(() => assertAppVersion('2.1.0')).not.toThrow();
    expect(() => assertAppVersion('2.1.1')).not.toThrow();
  });

  it('归属月按 +08:00 的拨号时刻计算，跨月边界正确', () => {
    // 2026-01-31T16:00:00Z = 上海 2026-02-01 00:00
    expect(belongMonthOf(Date.parse('2026-01-31T16:00:00.000Z'))).toBe('2026-02');
    expect(belongMonthOf(Date.parse('2026-01-31T15:59:59.000Z'))).toBe('2026-01');
  });

  it('40914 错误码来自 shared 单一来源', () => {
    expect(ERROR_CODE.THRESHOLD_SNAPSHOT_MISMATCH).toBe(40914);
    expect(ERROR_CODE.CALL_TOKEN_INVALID).toBe(40913);
    expect(ERROR_CODE.APP_VERSION_TOO_LOW).toBe(42207);
  });
});

describe('ISSUE-005/007 通话数据范围与列表字段裁剪', () => {
  const actor = (id: number, role: string) =>
    ({ id, role, account: 'u', supervisorId: null, tokenId: 't' }) as never;

  const sessionRow = {
    id: 1,
    customerId: 2,
    salesId: 10,
    direction: 'OUT',
    dialAt: new Date('2026-01-01T00:00:00.000Z'),
    callDateMs: Date.parse('2026-01-01T00:00:00.000Z'),
    durationSec: 30,
    isValid: 1,
    thresholdSnapshotSec: 30,
    thresholdLevel: THRESHOLD_LEVEL.L2,
    belongMonth: '2026-01',
    reasonCode: null,
    queueType: QUEUE_TYPE.NORMAL,
    dataSource: 'ANDROID',
    confidence: CONFIDENCE.HIGH,
    reviewStatus: REVIEW_STATUS.NONE,
    isCountedPerformance: 1,
    ownershipValid: 1,
    reportedAt: new Date('2026-01-01T00:01:00.000Z'),
    checksum: 'checksum-secret',
    dedupKey: 'dedup-secret',
    phoneHash: 'phone-hash-secret',
    deviceId: 'device-secret',
  } as CallSessionEntity;

  function makeListHarness(supervisedIds: readonly number[], rows: readonly CallSessionEntity[]) {
    const qb = {
      andWhere: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([...rows]),
      getRawAndEntities: vi.fn().mockResolvedValue({
        entities: [...rows],
        raw: rows.map(() => ({ sales_name: '陈彩云' })),
      }),
      getRawOne: vi.fn().mockResolvedValue({ total: '1', valid: '1', invalid: '0' }),
    };
    const sessions = {
      createQueryBuilder: vi.fn().mockReturnValue(qb),
      findOne: vi.fn().mockResolvedValue(rows[0] ?? null),
    };
    const users = {
      find: vi.fn((options: { where?: { id?: unknown; supervisorId?: number } }) =>
        Promise.resolve(
          options.where?.id !== undefined
            ? [{ id: 10, name: '陈彩云' }]
            : supervisedIds.map((id) => ({ id })),
        ),
      ),
    };
    const tokens = { findOne: vi.fn(), save: vi.fn() };
    const customers = { count: vi.fn(), find: vi.fn().mockResolvedValue([]) };
    const aes = { encrypt: vi.fn((v: string) => `enc:${v}`), decrypt: vi.fn((v: string) => v) };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    return {
      qb,
      sessions,
      users,
      service: new CallReportService(
        tokens as never,
        sessions as never,
        customers as never,
        users as never,
        aes as never,
        blind as never,
      ),
    };
  }

  it('CH-64 主管未指定 salesId 时看本人 + 所辖销售，且列表不外发签名材料', async () => {
    const { service, qb, users, sessions } = makeListHarness([10, 11], [sessionRow]);
    const rows = await service.list({}, actor(99, 'SUPERVISOR'));

    expect(users.find).toHaveBeenCalledWith({
      where: { supervisorId: 99 },
      select: { id: true },
    });
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id IN (:...salesIds)', {
      salesIds: [99, 10, 11],
    });
    expect(sessions.createQueryBuilder).toHaveBeenCalledWith('s');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, salesId: 10, durationSec: 30 });
    expect(rows[0]).not.toHaveProperty('checksum');
    expect(rows[0]).not.toHaveProperty('dedupKey');
    expect(rows[0]).not.toHaveProperty('phoneHash');
    expect(rows[0]).not.toHaveProperty('deviceId');
  });

  it('主管指定非所辖 salesId → 40302', async () => {
    const { service, sessions } = makeListHarness([10, 11], [sessionRow]);
    await expect(service.list({ salesId: 999 }, actor(99, 'SUPERVISOR'))).rejects.toThrow(
      BizException,
    );
    expect(sessions.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('主管详情非所辖销售 → 40302', async () => {
    const { service } = makeListHarness([10, 11], [{ ...sessionRow, salesId: 999 }]);
    await expect(service.detail(1, actor(99, 'SUPERVISOR'))).rejects.toThrow(BizException);
  });

  it('业务员即使传其他 salesId 也强制只查本人', async () => {
    const { service, qb, users } = makeListHarness([], [sessionRow]);
    await service.list({ salesId: 999 }, actor(7, 'SALES'));
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id = :salesId', { salesId: 7 });
    expect(users.find).toHaveBeenCalledWith({
      where: { id: expect.anything() },
      select: { id: true, name: true },
    });
  });

  it('管理员可查指定销售，列表字段仍裁剪', async () => {
    const { service, qb, users } = makeListHarness([], [sessionRow]);
    const rows = await service.list({ salesId: 10 }, actor(1, 'ADMIN'));
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id = :salesId', { salesId: 10 });
    expect(users.find).toHaveBeenCalledWith({
      where: { id: expect.anything() },
      select: { id: true, name: true },
    });
    expect(Object.keys(rows[0] ?? {})).not.toContain('checksum');
  });

  it('toCallSessionListItem 明确剔除敏感字段', () => {
    const item = toCallSessionListItem(sessionRow);
    expect(item).not.toHaveProperty('checksum');
    expect(item).not.toHaveProperty('dedupKey');
    expect(item).not.toHaveProperty('phoneHash');
    expect(item).not.toHaveProperty('deviceId');
    expect(item).not.toHaveProperty('callToken');
  });

  it('CH-54：时间范围与业务员筛选下推到 SQL，列表带业务员姓名', async () => {
    const { service, qb } = makeListHarness([], [sessionRow]);
    const rows = await service.list(
      { salesId: 10, fromMs: 1_000, toMs: 9_000 },
      actor(1, 'ADMIN'),
    );
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id = :salesId', { salesId: 10 });
    expect(qb.andWhere).toHaveBeenCalledWith('s.call_date_ms >= :fromMs', { fromMs: 1_000 });
    expect(qb.andWhere).toHaveBeenCalledWith('s.call_date_ms <= :toMs', { toMs: 9_000 });
    expect(rows[0]?.salesName).toBe('陈彩云');
  });

  it('CH-54：统计与列表共用同 scope 与时间过滤，返回总/有效/无效', async () => {
    const { service, qb } = makeListHarness([10, 11], [sessionRow]);
    const stats = await service.stats(
      { fromMs: 1_000, toMs: 9_000 },
      actor(99, 'SUPERVISOR'),
    );
    expect(stats).toEqual({ total: 1, valid: 1, invalid: 0 });
    // CH-64：主管本人（99）也纳入数据范围
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id IN (:...salesIds)', {
      salesIds: [99, 10, 11],
    });
    expect(qb.andWhere).toHaveBeenCalledWith('s.call_date_ms >= :fromMs', { fromMs: 1_000 });
    expect(qb.select).toHaveBeenCalledWith('COUNT(*)', 'total');
  });
});

describe('CH-64 主管本人通话可见性', () => {
  const actor = (id: number, role: string) =>
    ({ id, role, account: 'u', supervisorId: null, tokenId: 't' }) as never;
  const row = (salesId: number) =>
    ({ ...({
      id: 1,
      customerId: 2,
      salesId,
      direction: 'OUT',
      dialAt: new Date('2026-01-01T00:00:00.000Z'),
      callDateMs: Date.parse('2026-01-01T00:00:00.000Z'),
      durationSec: 11,
      isValid: 0,
      thresholdSnapshotSec: 30,
      thresholdLevel: THRESHOLD_LEVEL.L1,
      belongMonth: '2026-01',
      reasonCode: null,
      queueType: QUEUE_TYPE.NORMAL,
      dataSource: 'APP_TIMER_ANDROID',
      confidence: CONFIDENCE.MEDIUM,
      reviewStatus: REVIEW_STATUS.NONE,
      isCountedPerformance: 0,
      ownershipValid: 1,
      reportedAt: new Date('2026-01-01T00:01:00.000Z'),
      checksum: 'c',
      dedupKey: 'd',
      phoneHash: 'h',
      deviceId: 'dev',
    }), salesId }) as CallSessionEntity;

  function harness(rows: readonly CallSessionEntity[]) {
    const qb = {
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([...rows]),
    };
    const sessions = {
      createQueryBuilder: vi.fn().mockReturnValue(qb),
      findOne: vi.fn().mockResolvedValue(rows[0] ?? null),
    };
    const users = {
      find: vi.fn().mockResolvedValue([{ id: 10, name: '陈彩云' }]),
    };
    const service = new CallReportService(
      { findOne: vi.fn(), save: vi.fn() } as never,
      sessions as never,
      { count: vi.fn(), find: vi.fn().mockResolvedValue([]) } as never,
      users as never,
      { encrypt: vi.fn(), decrypt: vi.fn() } as never,
      { blindIndex: vi.fn() } as never,
    );
    return { service, qb, sessions };
  }

  it('主管本人拨打的通话在列表可见且详情不越权', async () => {
    const { service, qb } = harness([row(11)]);
    const rows = await service.list({}, actor(11, 'SUPERVISOR'));
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id IN (:...salesIds)', {
      salesIds: [11, 10],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.salesId).toBe(11);
    await expect(service.detail(1, actor(11, 'SUPERVISOR'))).resolves.toMatchObject({ salesId: 11 });
  });

  it('主管指定 salesId=本人时允许查询', async () => {
    const { service, qb } = harness([row(11)]);
    await service.list({ salesId: 11 }, actor(11, 'SUPERVISOR'));
    expect(qb.andWhere).toHaveBeenCalledWith('s.sales_id IN (:...salesIds)', { salesIds: [11] });
  });
});

describe('CH-75 通话列表卡片扩展字段', () => {
  it('toCallSessionListItem 透出明文号码/客户姓名/行业/客户归属', () => {
    const item = toCallSessionListItem(
      {
        id: 1,
        salesId: 4,
        customerId: 7,
        dialedPhoneMask: '138****1234',
        isCountedPerformance: 1,
        ownershipValid: 1,
        hasRecording: 0,
      } as never,
      '陈彩云',
      {
        customerName: '张三',
        customerIndustry: '租赁行业',
        customerOwnerName: '李四',
        dialedPhonePlain: '13800001234',
      },
    );
    expect(item.dialedPhonePlain).toBe('13800001234');
    expect(item.customerName).toBe('张三');
    expect(item.customerIndustry).toBe('租赁行业');
    expect(item.customerOwnerName).toBe('李四');
  });
});
