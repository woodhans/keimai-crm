/**
 * CH-29 个人中心服务：个人信息 / 改密码 / 改手机号。
 * 所有写操作均留 sys_operation_log 审计；密码 argon2id 哈希，永不回传。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { Repository } from 'typeorm';
import { ERROR_CODE } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { SysUserEntity } from './user.entity';
import { OperationLogEntity } from './operation-log.entity';
import { SmsService } from './sms.service';
import type {
  BindPhoneRequest,
  BindPhoneResult,
  ChangePasswordRequest,
  ChangePasswordResult,
  ProfileResponse,
} from './profile.dto';

@Injectable()
export class ProfileService {
  constructor(
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
    @InjectRepository(OperationLogEntity) private readonly logs: Repository<OperationLogEntity>,
    private readonly sms: SmsService,
  ) {}

  /** 个人信息（含手机号）。 */
  public async me(userId: number): Promise<ProfileResponse> {
    const row = await this.users.findOne({ where: { id: userId } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    return this.toProfile(row);
  }

  /** 修改密码：先校验两次新密码一致，再校验旧密码，最后 argon2id 重哈希。 */
  public async changePassword(
    userId: number,
    input: ChangePasswordRequest,
  ): Promise<ChangePasswordResult> {
    if (input.newPassword !== input.confirmPassword) {
      throw new BizException(ERROR_CODE.PASSWORD_CONFIRM_MISMATCH);
    }
    const row = await this.users
      .createQueryBuilder('u')
      .addSelect('u.pwdHash')
      .where('u.id = :id', { id: userId })
      .getOne();
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);

    let matched = false;
    try {
      matched = await argon2.verify(row.pwdHash, input.oldPassword);
    } catch {
      matched = false;
    }
    if (!matched) throw new BizException(ERROR_CODE.OLD_PASSWORD_WRONG);

    row.pwdHash = await argon2.hash(input.newPassword);
    await this.users.save(row);
    await this.audit(userId, 'PASSWORD_CHANGED', { userId });
    return { userId, changedAt: new Date().toISOString() };
  }

  /** 给新手机号发验证码（发送频率与验证码存储由 SmsService 负责）。 */
  public async sendPhoneCode(
    phone: string,
  ): Promise<{ expiresIn: number; devCode?: string }> {
    // 双防线：DTO 已校验一次；此处再守一次，供 APP 等绕过 DTO 的调用复用。
    if (!/^1[3-9]\d{9}$/.test(phone)) throw new BizException(ERROR_CODE.INVALID_PHONE);
    return this.sms.sendCode(phone);
  }

  /** 改绑手机号：只验证新手机号验证码；全局唯一性冲突则拒绝。 */
  public async bindPhone(userId: number, input: BindPhoneRequest): Promise<BindPhoneResult> {
    if (!/^1[3-9]\d{9}$/.test(input.phone)) throw new BizException(ERROR_CODE.INVALID_PHONE);
    await this.sms.verifyCode(input.phone, input.code);

    const dup = await this.users.findOne({ where: { phone: input.phone } });
    if (dup !== null && dup.id !== userId) {
      throw new BizException(ERROR_CODE.PHONE_ALREADY_BOUND);
    }

    const row = await this.users.findOne({ where: { id: userId } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    const previous = row.phone;
    row.phone = input.phone;
    await this.users.save(row);
    await this.audit(userId, 'PHONE_CHANGED', { userId, previous, current: input.phone });
    return { userId, phone: input.phone, profile: await this.toProfile(row) };
  }

  private async toProfile(row: SysUserEntity): Promise<ProfileResponse> {
    let supervisorName: string | null = null;
    if (row.supervisorId !== null) {
      const supervisor = await this.users.findOne({ where: { id: row.supervisorId } });
      supervisorName = supervisor?.name ?? null;
    }
    return {
      id: row.id,
      name: row.name,
      account: row.account,
      role: row.role,
      phone: row.phone ?? null,
      simPhones: row.simPhones ?? null,
      status: row.status,
      supervisorId: row.supervisorId ?? null,
      supervisorName,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : '',
    };
  }

  private async audit(
    operatorId: number,
    action: string,
    detail: Record<string, unknown>,
  ): Promise<void> {
    const log = new OperationLogEntity();
    log.userId = operatorId;
    log.action = action;
    log.target = 'sys_user';
    log.bizType = 'USER';
    log.bizId = operatorId;
    log.detail = detail;
    await this.logs.save(log);
  }
}
