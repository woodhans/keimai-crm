/** CH-29 个人中心服务单测（mock Repository / SmsService，不连库）。 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_CODE, ROLE } from '@keimai/shared';
import { ProfileService } from './profile.service';
import { BizException } from '../../common/filters/biz.exception';
import type { OperationLogEntity } from './operation-log.entity';
import type { SysUserEntity } from './user.entity';

const hash = '$argon2id$v=19$m=65536,t=3,p=4$l1AJt4zIwfRFp2mPuz2gtQ$+56CtxG1ciTLSiu5pZ13TOTGs+oB+H9Hwj1xi5FfoK4';

function makeUser(overrides: Partial<SysUserEntity> = {}): SysUserEntity {
  return {
    id: 5,
    name: '罗伟民',
    account: 'luo_wm',
    phone: null,
    pwdHash: hash,
    role: ROLE.SALES,
    status: 1,
    supervisorId: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as SysUserEntity;
}

describe('ProfileService — CH-29 个人中心', () => {
  let users: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let logs: { save: ReturnType<typeof vi.fn> };
  let sms: { sendCode: ReturnType<typeof vi.fn>; verifyCode: ReturnType<typeof vi.fn> };
  let service: ProfileService;

  beforeEach(() => {
    users = {
      findOne: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockImplementation(async (u: SysUserEntity) => u),
      createQueryBuilder: vi.fn(),
    };
    logs = { save: vi.fn().mockResolvedValue(undefined) };
    sms = {
      sendCode: vi.fn().mockResolvedValue({ expiresIn: 300, devCode: '123456' }),
      verifyCode: vi.fn().mockResolvedValue(undefined),
    };
    service = new ProfileService(
      users as never,
      logs as never,
      sms as never,
    );
  });

  it('me 返回手机号，且不返回 pwdHash', async () => {
    users.findOne.mockResolvedValueOnce(makeUser({ phone: '13875607880' }));
    const profile = await service.me(5);
    expect(profile.phone).toBe('13875607880');
    expect(profile).not.toHaveProperty('pwdHash');
  });

  it('改密码：两次新密码不一致时先拒绝，且不触碰用户表', async () => {
    await expect(
      service.changePassword(5, {
        oldPassword: '13875607880',
        newPassword: 'newpass123',
        confirmPassword: 'different',
      }),
    ).rejects.toMatchObject({ code: ERROR_CODE.PASSWORD_CONFIRM_MISMATCH });
    expect(users.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('改绑手机号：验证码错误时直接拒绝，不写库', async () => {
    sms.verifyCode.mockRejectedValueOnce(new BizException(ERROR_CODE.SMS_CODE_INVALID));
    await expect(service.bindPhone(5, { phone: '13800000000', code: '123456' })).rejects.toMatchObject({
      code: ERROR_CODE.SMS_CODE_INVALID,
    });
    expect(users.save).not.toHaveBeenCalled();
  });

  it('改绑手机号：号码被他人占用时拒绝', async () => {
    users.findOne.mockResolvedValueOnce(makeUser({ id: 99 }));
    await expect(service.bindPhone(5, { phone: '13800000000', code: '123456' })).rejects.toMatchObject({
      code: ERROR_CODE.PHONE_ALREADY_BOUND,
    });
    expect(users.save).not.toHaveBeenCalled();
  });

  it('改绑手机号：验证通过后写入 phone 并留审计', async () => {
    const row = makeUser();
    users.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(row);
    const result = await service.bindPhone(5, { phone: '13800000000', code: '123456' });
    expect(users.save).toHaveBeenCalledTimes(1);
    expect(row.phone).toBe('13800000000');
    expect(result.profile.phone).toBe('13800000000');
    expect(logs.save).toHaveBeenCalledTimes(1);
    const log = logs.save.mock.calls[0]?.[0] as OperationLogEntity;
    expect(log.action).toBe('PHONE_CHANGED');
  });

  it('发送验证码直接委托 SmsService，原样透传 devCode', async () => {
    const result = await service.sendPhoneCode('13800000000');
    expect(sms.sendCode).toHaveBeenCalledWith('13800000000');
    expect(result.devCode).toBe('123456');
  });

  it('非法手机号被服务层拒绝（42219），不触发短信发送', async () => {
    await expect(service.sendPhoneCode('123')).rejects.toMatchObject({
      code: ERROR_CODE.INVALID_PHONE,
    });
    expect(sms.sendCode).not.toHaveBeenCalled();
  });
});
