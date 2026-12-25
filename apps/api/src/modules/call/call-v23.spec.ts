/** V2.3：多号码拨号、通话号码留存、备注与续拨回归用例。 */

import { describe, expect, it, vi } from 'vitest';
import { ROLE } from '@keimai/shared';
import { CallTokenService } from './call-token.service';
import { CallReportService, toCallSessionListItem } from './call-report.service';
import { parseTokenRequest } from './call.dto';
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
    return {
      tokens,
      logs,
      customers,
      aes,
      blind,
      service: new CallTokenService(
        tokens as never,
        customers as never,
        logs as never,
        thresholds as never,
        aes as never,
        blind as never,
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
});
