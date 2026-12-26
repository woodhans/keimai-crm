/** CH-29 个人中心 DTO。字段一律避开 name（见 CH-28 的 Function.name 污染铁律）。 */

import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Role } from '@keimai/shared';

/** 修改密码：旧密码 + 两次新密码。 */
export class ChangePasswordRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  public oldPassword!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  @MaxLength(128)
  public newPassword!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  public confirmPassword!: string;
}

/** 发送短信验证码：只认中国大陆 11 位手机号。 */
export class SendSmsCodeRequest {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  public phone!: string;
}

/** 绑定新手机号：新手机号 + 该号收到的验证码。 */
export class BindPhoneRequest {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  public phone!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  public code!: string;
}

export interface ProfileResponse {
  readonly id: number;
  readonly name: string;
  readonly account: string;
  readonly role: Role;
  readonly phone: string | null;
  /** CH-50：主卡;副卡1;副卡2（供 APP 选卡呼叫）。 */
  readonly simPhones: string | null;
  readonly status: number;
  readonly supervisorId: number | null;
  readonly supervisorName: string | null;
  readonly createdAt: string;
}

export interface ChangePasswordResult {
  readonly userId: number;
  readonly changedAt: string;
}

export interface BindPhoneResult {
  readonly userId: number;
  readonly phone: string;
  readonly profile: ProfileResponse;
}
