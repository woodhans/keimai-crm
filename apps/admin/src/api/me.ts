/** CH-29 个人中心 API：个人信息 / 改密码 / 改手机号（含短信验证码）。 */

import { apiGet, apiPost } from './client';
import type { Role } from '@keimai/shared';

export interface Profile {
  readonly id: number;
  readonly name: string;
  readonly account: string;
  readonly role: Role;
  readonly phone: string | null;
  readonly status: number;
  readonly supervisorId: number | null;
  readonly supervisorName: string | null;
  readonly createdAt: string;
}

export interface SendCodeResult {
  readonly expiresIn: number;
  /** 开发模式回传的验证码；生产模式不返回。 */
  readonly devCode?: string;
}

export interface ChangePasswordInput {
  readonly oldPassword: string;
  readonly newPassword: string;
  readonly confirmPassword: string;
}

export interface BindPhoneInput {
  readonly phone: string;
  readonly code: string;
}

export interface BindPhoneResult {
  readonly userId: number;
  readonly phone: string;
  readonly profile: Profile;
}

export function getMyProfile(): Promise<Profile> {
  return apiGet<Profile>('/me');
}

export function sendPhoneCode(phone: string): Promise<SendCodeResult> {
  return apiPost<SendCodeResult>('/me/phone/code', { phone });
}

export function changeMyPassword(input: ChangePasswordInput): Promise<unknown> {
  return apiPost('/me/password', input);
}

export function bindMyPhone(input: BindPhoneInput): Promise<BindPhoneResult> {
  return apiPost<BindPhoneResult>('/me/phone', input);
}
