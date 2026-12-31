/** V2.3：多号码拨号、通话号码留存、备注与续拨回归用例。 */

import { describe, expect, it, vi } from 'vitest';
import { ROLE } from '@keimai/shared';
import { CallTokenService } from './call-token.service';
import { CallReportService, toCallSessionListItem } from './call-report.service';
import { parseRedialRequest, parseReport, parseTokenRequest } from './call.dto';
import { belongMonthOf } from './call-judge.domain';
import { BizException } from '../../common/filters/biz.exception';
import { CallSessionEntity } from './call.entity';
import { CustomerEntity } from '../customer/customer.entity';

const actor = (id: number, role: string) =>
  ({ id, role, account: 'u', supervisorId: null, tokenId: 't' }) as never;

describe('V2.3 多号码拨号', () => {
  function makeTokenService(phones = '13800000001;13900000002', morePhones = '010-8888') {
    const tokens = { create: vi.fn((v: unknown) => v), save: vi.fn() };
    const customers = {
      findOne: vi.fn().mockResolvedValue({
        id: 7,
        ownerId: 11,
        phoneEnc: Buffer.from('enc', 'utf8'),
        morePhones,
      } as CustomerEntity),
    };
    const logs = { save: vi.fn() };
    const thresholds = {
      effectiveForToken: vi.fn().mockResolvedValue({ sec: 30, level: 'L2', configId: 1 }),
    };
    const aes = {
      decrypt: vi.fn().mockReturnValue(phones),
      encrypt: vi.fn((v: string) => `enc:${v}`),
    };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    const events = { publish: vi.fn().mockResolvedValue(undefined) };
    return {
      tokens,
      logs,
      customers,
      aes,
      blind,
      events,
      service: new CallTokenService(
        tokens as never,
        customers as never,
        logs as never,
        thresholds as never,
        aes as never,
        blind as never,
        events as never,
      ),
    };
  }

  const baseInput = {
    customerId: 7,
    appVersion: '2.1.0',
    deviceId: 'd1',
    clientRequestId: 'c1',
  };

  it('指定第二个手机号时按该号码重算盲索引', async () => {
    const { service, tokens, blind } = makeTokenService();
    const result = await service.issue({ ...baseInput, phone: '13900000002' }, actor(11, ROLE.SALES));
    expect(blind.blindIndex).toHaveBeenCalledWith('13900000002');
    expect(tokens.save).toHaveBeenCalledWith(
      expect.objectContaining({ phoneHash: 'hash:13900000002' }),
    );
    expect(result.phone).toBe('13900000002');
  });

  it('更多电话（固话）也能被选中', async () => {
    const { service } = makeTokenService();
    const issued = await service.issue({ ...baseInput, phone: '010-8888' }, actor(11, ROLE.SALES));
    expect(issued.phone).toBe('010-8888');
  });

  it('指定不属于该客户的号码 → 42201', async () => {
    const { service, tokens } = makeTokenService();
    await expect(
      service.issue({ ...baseInput, phone: '120' }, actor(11, ROLE.SALES)),
    ).rejects.toThrow(BizException);
    expect(tokens.save).not.toHaveBeenCalled();
  });

  it('旧包回传脱敏串 → 按掩码匹配真实号码，不报 42201', async () => {
    const { service, blind } = makeTokenService();
    const issued = await service.issue(
      { ...baseInput, phone: '138****0001' },
      actor(11, ROLE.SALES),
    );
    expect(issued.phone).toBe('13800000001');
    expect(blind.blindIndex).toHaveBeenCalledWith('13800000001');
  });

  it('脱敏串但掩码不匹配本客户任何号码 → 42201', async () => {
    const { service, tokens } = makeTokenService();
    await expect(
      service.issue({ ...baseInput, phone: '999****8888' }, actor(11, ROLE.SALES)),
    ).rejects.toThrow(BizException);
    expect(tokens.save).not.toHaveBeenCalled();
  });
});

describe('V2.3 通话备注与续拨目标', () => {
  function makeReportService(row: CallSessionEntity, supervisedIds: readonly number[] = []) {
    const sessions = {
      findOne: vi.fn().mockResolvedValue(row),
      update: vi.fn(),
      createQueryBuilder: vi.fn(),
    };
    const users = { find: vi.fn().mockResolvedValue(supervisedIds.map((id) => ({ id }))) };
    const aes = {
      decrypt: vi.fn().mockReturnValue('13900000002'),
      encrypt: vi.fn((v: string) => `enc:${v}`),
    };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    return {
      sessions,
      service: new CallReportService(
        { findOne: vi.fn(), save: vi.fn() } as never,
        sessions as never,
        { count: vi.fn() } as never,
        users as never,
        aes as never,
        blind as never,
      ),
    };
  }

  const row = {
    id: 9,
    customerId: 7,
    salesId: 11,
    dialedPhoneEnc: Buffer.from('enc', 'utf8'),
    dialedPhoneMask: '139****0002',
    note: '已销号',
    noteUpdatedAt: new Date('2026-12-15T00:00:00.000Z'),
    noteUpdatedBy: 11,
  } as CallSessionEntity;

  it('列表 DTO 带备注与脱敏号码，仍不泄露签名材料', () => {
    const item = toCallSessionListItem(row);
    expect(item).toMatchObject({
      dialedPhoneMask: '139****0002',
      note: '已销号',
      noteUpdatedBy: 11,
    });
    expect(item).not.toHaveProperty('dialedPhoneEnc');
    expect(item).not.toHaveProperty('checksum');
    expect(item).not.toHaveProperty('dedupKey');
    expect(item).not.toHaveProperty('phoneHash');
  });

  it('续拨返回服务端解密的真实号码', async () => {
    const { service } = makeReportService(row);
    const target = await service.redialPhone(9, actor(11, ROLE.SALES));
    expect(target).toEqual({ customerId: 7, phone: '13900000002' });
  });

  it('历史记录没有号码时不可续拨', async () => {
    const { service } = makeReportService({ ...row, dialedPhoneEnc: null });
    await expect(service.redialPhone(9, actor(11, ROLE.SALES))).rejects.toThrow(BizException);
  });

  it('备注写入带更新时间与更新人', async () => {
    const { service, sessions } = makeReportService(row);
    await service.updateNote(9, '  有购买意向  ', actor(11, ROLE.SALES));
    expect(sessions.update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ note: '有购买意向', noteUpdatedBy: 11 }),
    );
  });

  it('非本人修改备注 → 40302', async () => {
    const { service, sessions } = makeReportService(row);
    await expect(service.updateNote(9, 'x', actor(12, ROLE.SALES))).rejects.toThrow(BizException);
    expect(sessions.update).not.toHaveBeenCalled();
  });

  it('主管可修改所辖销售通话备注', async () => {
    const { service, sessions } = makeReportService(row, [11]);
    await expect(
      service.updateNote(9, '主管备注', actor(99, ROLE.SUPERVISOR)),
    ).resolves.toBeUndefined();
    expect(sessions.update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ note: '主管备注', noteUpdatedBy: 99 }),
    );
  });

  it('主管不可修改非所辖销售通话备注', async () => {
    const { service, sessions } = makeReportService(row, [12]);
    await expect(service.updateNote(9, '越权', actor(99, ROLE.SUPERVISOR))).rejects.toThrow(
      BizException,
    );
    expect(sessions.update).not.toHaveBeenCalled();
  });
});

describe('CH-47 显式 null 字段兼容', () => {
  it('APP 传入 phone=null + phoneIndex=1 时不再触发 42201', () => {
    expect(
      parseTokenRequest({
        customerId: 3062,
        phone: null,
        phoneIndex: 1,
        appVersion: '2.1.0',
        deviceId: '4425c1206caeafd5',
        clientRequestId: 'effce8fa-75fc-4658-ba18-eb038f9770e1',
      }),
    ).toEqual({
      customerId: 3062,
      phoneIndex: 1,
      appVersion: '2.1.0',
      deviceId: '4425c1206caeafd5',
      clientRequestId: 'effce8fa-75fc-4658-ba18-eb038f9770e1',
    });
  });

  it('phoneHash=null 等可空字段同样被剥离', () => {
    expect(
      parseTokenRequest({
        customerId: 7,
        phoneHash: null,
        phone: null,
        phoneIndex: null,
        appVersion: '2.1.0',
        deviceId: 'd1',
        clientRequestId: 'c1',
      }),
    ).toEqual({
      customerId: 7,
      appVersion: '2.1.0',
      deviceId: 'd1',
      clientRequestId: 'c1',
    });
  });

  it('CH-49 手动拨号：customerId=null + 合法手机号 + sourceSim', () => {
    expect(
      parseTokenRequest({
        customerId: null,
        phone: '13800000001',
        sourceSim: '13900000002',
        appVersion: '2.1.0',
        deviceId: 'd1',
        clientRequestId: 'c1',
      }),
    ).toEqual({
      customerId: null,
      phone: '13800000001',
      sourceSim: '13900000002',
      appVersion: '2.1.0',
      deviceId: 'd1',
      clientRequestId: 'c1',
    });
  });

  it('CH-49 手动拨号拒绝非法手机号', () => {
    expect(() =>
      parseTokenRequest({
        customerId: null,
        phone: '12345',
        appVersion: '2.1.0',
        deviceId: 'd1',
        clientRequestId: 'c1',
      }),
    ).toThrow(BizException);
  });
});

describe('CH-49/50 手动拨号与来源卡留痕', () => {
  function makeManualService(matchedCustomerId: number | null) {
    const tokens = { create: vi.fn((v: unknown) => v), save: vi.fn() };
    const customers = {
      findOne: vi.fn().mockResolvedValue(
        matchedCustomerId === null ? null : { id: matchedCustomerId, ownerId: 11 },
      ),
    };
    const logs = { save: vi.fn() };
    const thresholds = {
      effectiveForToken: vi.fn().mockResolvedValue({ sec: 30, level: 'L1', configId: 1 }),
    };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    const events = { publish: vi.fn().mockResolvedValue(undefined) };
    const service = new CallTokenService(
      tokens as never,
      customers as never,
      logs as never,
      thresholds as never,
      { decrypt: vi.fn(), encrypt: vi.fn(), mask: vi.fn((v: string) => v) } as never,
      blind as never,
      events as never,
    );
    return { service, tokens, logs, thresholds, events };
  }

  const input = {
    customerId: null,
    phone: '13800000001',
    sourceSim: '13900000002',
    appVersion: '2.1.0',
    deviceId: 'd1',
    clientRequestId: 'c1',
  };

  it('号码未命中客户时 customerId=null 签发，并记录 sourceSim', async () => {
    const { service, tokens, logs, thresholds } = makeManualService(null);
    const result = await service.issue(input, actor(11, ROLE.SALES));
    expect(result.phone).toBe('13800000001');
    expect(result.phoneHash).toBe('hash:13800000001');
    expect(tokens.create).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: null, sourceSim: '13900000002' }),
    );
    expect(logs.save).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ manualDial: true, sourceSim: '13900000002' }) }),
    );
    expect(thresholds.effectiveForToken).toHaveBeenCalledWith(null);
  });

  it('号码盲索引命中已有客户时自动关联 customerId 并回传', async () => {
    const { service, tokens } = makeManualService(42);
    const result = await service.issue(input, actor(11, ROLE.SALES));
    expect(result.customerId).toBe(42);
    expect(tokens.create).toHaveBeenCalledWith(expect.objectContaining({ customerId: 42 }));
  });

  it('CH-50 续拨请求可携带 sourceSim', () => {
    expect(
      parseRedialRequest({
        sourceSim: '13900000002',
        appVersion: '2.1.0',
        deviceId: 'd1',
        clientRequestId: 'c1',
      }),
    ).toMatchObject({ sourceSim: '13900000002' });
  });
});

describe('CH-49/50 手动拨号上报以令牌 customerId 为准', () => {
  it('令牌命中客户时，旧端回传 customerId=null 也按令牌归属并计入绩效', async () => {
    const issuedAt = new Date();
    const callDateMs = issuedAt.getTime();
    const sessions = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((v: unknown) => v),
      save: vi.fn((v: unknown) => Promise.resolve(v)),
    };
    const tokens = {
      findOne: vi.fn().mockResolvedValue({
        callToken: 't1',
        status: 'ISSUED',
        salesId: 11,
        activeExpiresAt: new Date(callDateMs + 60_000),
        phoneHash: 'hash:13800000001',
        thresholdSnapshotSec: 30,
        thresholdLevel: 'L2',
        issuedAt,
        customerId: 42,
        sourceSim: '13900000002',
      }),
      save: vi.fn(),
    };
    const customers = { count: vi.fn().mockResolvedValue(1) };
    const users = { find: vi.fn().mockResolvedValue([]) };
    const aes = { encrypt: vi.fn((v: string) => `enc:${v}`), decrypt: vi.fn((v: string) => v) };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    const service = new CallReportService(
      tokens as never,
      sessions as never,
      customers as never,
      users as never,
      aes as never,
      blind as never,
    );

    const result = await service.report(
      {
        callToken: 't1',
        salesId: 11,
        customerId: null,
        phoneHash: 'hash:13800000001',
        callDateMs,
        durationSec: 45,
        direction: 'OUTGOING',
        dataSource: 'CALLLOG_ANDROID',
        deviceId: 'd1',
        offline: false,
        dialAt: issuedAt.toISOString(),
        belongMonth: belongMonthOf(callDateMs),
        thresholdSnapshotSec: 30,
        thresholdLevel: 'L2',
        thresholdIssuedAt: issuedAt.toISOString(),
        confidence: 'HIGH',
        reviewStatus: 'NONE',
        queueType: 'NORMAL',
        reasonCode: null,
        isCountedPerformance: false,
        dedupKey: 'dk1',
        checksum: '0'.repeat(64),
        dialedPhone: '13800000001',
        reportedAt: issuedAt.toISOString(),
        appVersion: '2.1.0',
        clientRequestId: 'c1',
      } as never,
      actor(11, ROLE.SALES),
    );

    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 42,
        ownershipValid: 1,
        sourceSim: '13900000002',
      }),
    );
    expect(result.isValid).toBe(true);
  });
});

describe('CH-53 call.dialing 事件发布', () => {
  function makeHarness(matchedCustomerId: number | null) {
    const tokens = { create: vi.fn((v: unknown) => v), save: vi.fn() };
    const customers = {
      findOne: vi.fn().mockResolvedValue(
        matchedCustomerId === null
          ? null
          : { id: matchedCustomerId, ownerId: 11, phoneEnc: Buffer.from('enc', 'utf8'), morePhones: null },
      ),
    };
    const logs = { save: vi.fn() };
    const thresholds = {
      effectiveForToken: vi.fn().mockResolvedValue({ sec: 30, level: 'L1', configId: 1 }),
    };
    const blind = { blindIndex: vi.fn((v: string) => `hash:${v}`) };
    const events = { publish: vi.fn().mockResolvedValue(undefined) };
    const service = new CallTokenService(
      tokens as never,
      customers as never,
      logs as never,
      thresholds as never,
      {
        decrypt: vi.fn().mockReturnValue('13800000001;13900000002'),
        encrypt: vi.fn(),
        mask: vi.fn((v: string) => v),
      } as never,
      blind as never,
      events as never,
    );
    return { service, events };
  }

  it('客户呼叫签发令牌后发布 USER 作用域事件，载荷不含明文手机号', async () => {
    const { service, events } = makeHarness(7);
    const result = await service.issue(
      { customerId: 7, sourceSim: '13900000002', appVersion: '2.1.0', deviceId: 'd1', clientRequestId: 'c1' },
      actor(11, ROLE.SALES),
    );
    expect(events.publish).toHaveBeenCalledTimes(1);
    const [eventName, scope, payload] = events.publish.mock.calls[0] ?? [];
    expect(eventName).toBe('call.dialing');
    expect(scope).toEqual({ type: 'USER', id: 11 });
    expect(payload).toMatchObject({
      salesId: 11,
      customerId: 7,
      callToken: result.callToken,
      sourceSim: '13900000002',
      manualDial: false,
    });
    expect(JSON.stringify(payload)).not.toContain('13800000001');
  });

  it('手动拨号命中已有客户时发布事件并标记 manualDial=true', async () => {
    const { service, events } = makeHarness(42);
    await service.issue(
      { customerId: null, phone: '13800000001', sourceSim: '13900000002', appVersion: '2.1.0', deviceId: 'd1', clientRequestId: 'c1' },
      actor(11, ROLE.SALES),
    );
    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish.mock.calls[0]?.[2]).toMatchObject({
      salesId: 11,
      customerId: 42,
      manualDial: true,
    });
  });

  it('手动拨号未命中客户时不发布事件（PC 无详情可跳）', async () => {
    const { service, events } = makeHarness(null);
    await service.issue(
      { customerId: null, phone: '13800000001', appVersion: '2.1.0', deviceId: 'd1', clientRequestId: 'c1' },
      actor(11, ROLE.SALES),
    );
    expect(events.publish).not.toHaveBeenCalled();
  });
});

/** CH-55：Room 队列上报体含显式 null（customerId / dialedPhone / reasonCode），必须能解析入账。 */
describe('CH-55 队列上报形状兼容', () => {
  const baseReport = {
    callToken: 'tok-1',
    salesId: 4,
    customerId: null,
    phoneHash: 'a'.repeat(64),
    callDateMs: 1_765_000_000_000,
    durationSec: 0,
    direction: 'OUTGOING',
    dataSource: 'APP_TIMER_ANDROID',
    deviceId: 'd1',
    offline: false,
    dialAt: '2026-12-26T12:00:00+08:00',
    belongMonth: '2026-12',
    thresholdSnapshotSec: 30,
    thresholdLevel: 'L1',
    thresholdIssuedAt: '2026-12-26T11:59:00+08:00',
    confidence: 'LOW',
    reviewStatus: 'NONE',
    queueType: 'NORMAL',
    reasonCode: null,
    isCountedPerformance: false,
    dedupKey: '0'.repeat(64),
    checksum: '0'.repeat(64),
    dialedPhone: null,
    reportedAt: '2026-12-26T12:01:00+08:00',
    appVersion: '2.1.0',
    clientRequestId: 'c1',
  };

  it('手动拨号 customerId=null 与显式 null 可选字段均可解析', () => {
    const parsed = parseReport(baseReport);
    expect(parsed.report.customerId).toBeNull();
    expect(parsed.report.dialedPhone).toBeUndefined();
    expect(parsed.report.reasonCode).toBeNull();
  });

  it('客户呼叫 customerId 为正整数时照常解析', () => {
    const parsed = parseReport({ ...baseReport, customerId: 3062 });
    expect(parsed.report.customerId).toBe(3062);
  });
});

/** CH-56：通话录音入库与播放范围校验。 */
describe('CH-56 通话录音', () => {
  function harness(row: CallSessionEntity) {
    const sessions = {
      findOne: vi.fn().mockResolvedValue(row),
      update: vi.fn().mockResolvedValue(undefined),
    };
    const recordings = {
      create: vi.fn((v: unknown) => v),
      save: vi.fn().mockResolvedValue(undefined),
      findOne: vi.fn().mockResolvedValue({
        mime: 'audio/mp4',
        fileSize: 128,
        audioBlob: Buffer.from('audio-bytes'),
      }),
    };
    const service = new CallReportService(
      {} as never,
      sessions as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      recordings as never,
    );
    return { service, sessions, recordings };
  }

  const baseRow = {
    id: 9,
    salesId: 4,
    hasRecording: 0,
  } as CallSessionEntity;

  it('录音二进制入 call_recording 并置 has_recording=1', async () => {
    const { service, sessions, recordings } = harness(baseRow);
    const res = await service.saveRecording(9, actor(4, ROLE.SALES), Buffer.from('audio-bytes'), 'audio/mp4', 12);
    expect(res).toEqual({ uploaded: true, size: 11 });
    expect(recordings.save).toHaveBeenCalledTimes(1);
    expect(sessions.update).toHaveBeenCalledWith(9, { hasRecording: 1 });
  });

  it('非 audio/* 或超限录音返回 42201', async () => {
    const { service, recordings } = harness(baseRow);
    await expect(service.saveRecording(9, actor(4, ROLE.SALES), Buffer.from('x'), 'text/plain', 1))
      .rejects.toMatchObject({ code: 42201 });
    await expect(service.saveRecording(9, actor(4, ROLE.SALES), Buffer.alloc(21 * 1024 * 1024), 'audio/mp4', 1))
      .rejects.toMatchObject({ code: 42201 });
    expect(recordings.save).not.toHaveBeenCalled();
  });

  it('未上传录音时读取返回 40401，已上传可读回二进制', async () => {
    const { service } = harness({ ...baseRow, hasRecording: 0 });
    await expect(service.recordingOf(9, actor(4, ROLE.SALES))).rejects.toMatchObject({ code: 40401 });

    const ready = harness({ ...baseRow, hasRecording: 1 });
    const rec = await ready.service.recordingOf(9, actor(4, ROLE.SALES));
    expect(rec.mime).toBe('audio/mp4');
    expect(rec.buffer.toString()).toBe('audio-bytes');
  });

  it('越权读取他人录音返回 40302', async () => {
    const { service } = harness({ ...baseRow, hasRecording: 1 });
    await expect(service.recordingOf(9, actor(99, ROLE.SALES))).rejects.toMatchObject({ code: 40302 });
  });
});

describe('CH-68 管理员拨号不发布跳转事件', () => {
  // 复用上方 makeHarness 需在同一文件作用域：此用例直接追加在 call-v23.spec.ts 末尾
  it('ADMIN 签发令牌时不发布 call.dialing（管理员 PC 绝不跳转）', async () => {
    // 通过本文件已有的 makeHarness 构造（闭包在上一 describe 内不可见，故此处独立构造）
    const tokens = { create: vi.fn((v: unknown) => v), save: vi.fn() };
    const customers = {
      findOne: vi.fn().mockResolvedValue({
        id: 7,
        ownerId: null,
        phoneEnc: Buffer.from('enc'),
        morePhones: null,
      } as CustomerEntity),
    };
    const thresholds = { effectiveForToken: vi.fn().mockResolvedValue({ sec: 30, level: 'L1', configId: 1 }) };
    const blind = { blindIndex: vi.fn().mockReturnValue('hash:13800000001') };
    const events = { publish: vi.fn().mockResolvedValue(undefined) };
    const service = new CallTokenService(
      tokens as never,
      customers as never,
      { save: vi.fn() } as never,
      thresholds as never,
      { decrypt: vi.fn().mockReturnValue('13800000001'), encrypt: vi.fn() } as never,
      blind as never,
      events as never,
    );
    await service.issue(
      { customerId: 7, appVersion: '2.1.0', deviceId: 'd1', clientRequestId: 'c1' },
      actor(1, ROLE.ADMIN),
    );
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('CH-74 拨号键盘按手机号查历史通话', () => {
  const actor = (id: number, role: string) =>
    ({ id, role, account: 'u', supervisorId: null, tokenId: 't' }) as never;

  it('按 phoneHash 命中客户并返回含业务员/客户名/明文号码/备注的明细', async () => {
    const customers = {
      findOne: vi.fn().mockResolvedValue({ id: 88, name: '张三' }),
    };
    const qb = {
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        { id: 10, salesId: 4, callDateMs: 1767000000000, durationSec: 35, note: '已加微信' },
      ]),
    };
    const sessions = { createQueryBuilder: vi.fn().mockReturnValue(qb) };
    const users = { find: vi.fn().mockResolvedValue([{ id: 4, name: '陈彩云' }]) };
    const service = new CallReportService(
      { findOne: vi.fn(), save: vi.fn() } as never,
      sessions as never,
      customers as never,
      users as never,
      { encrypt: vi.fn(), decrypt: vi.fn() } as never,
      { blindIndex: vi.fn((v: string) => `hash:${v}`) } as never,
    );
    const rows = await service.historyByPhone('13800001234', actor(1, 'ADMIN'));
    expect(customers.findOne).toHaveBeenCalledWith({
      where: { phoneHash: 'hash:13800001234' },
      select: { id: true, name: true },
    });
    expect(rows).toEqual([
      {
        id: 10,
        salesName: '陈彩云',
        customerName: '张三',
        phonePlain: '13800001234',
        callDateMs: 1767000000000,
        durationSec: 35,
        note: '已加微信',
      },
    ]);
  });

  it('非法手机号或未命中客户返回空列表', async () => {
    const customers = { findOne: vi.fn().mockResolvedValue(null) };
    const service = new CallReportService(
      {} as never,
      {} as never,
      customers as never,
      {} as never,
      {} as never,
      { blindIndex: vi.fn((v: string) => `hash:${v}`) } as never,
    );
    expect(await service.historyByPhone('123', actor(1, 'ADMIN'))).toEqual([]);
    expect(await service.historyByPhone('13800001234', actor(1, 'ADMIN'))).toEqual([]);
  });
});
