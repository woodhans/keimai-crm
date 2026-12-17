/** 明文手机号归属感知判定：ADMIN 全量，SALES/SUPERVISOR 仅自己名下与公共池。纯函数单测。 */

import { describe, expect, it } from 'vitest';
import { ROLE } from '../enums/role.enum';
import { canReadPlainPhoneForCustomer } from './permission.constant';

describe('canReadPlainPhoneForCustomer（明文手机号归属感知）', () => {
  it('ADMIN 看任意客户都可见（含他人名下）', () => {
    expect(canReadPlainPhoneForCustomer(ROLE.ADMIN, 999, 9)).toBe(true);
    expect(canReadPlainPhoneForCustomer(ROLE.ADMIN, null, 9)).toBe(true);
  });

  it('SALES：公共池与自己名下可见', () => {
    expect(canReadPlainPhoneForCustomer(ROLE.SALES, null, 9)).toBe(true);
    expect(canReadPlainPhoneForCustomer(ROLE.SALES, 9, 9)).toBe(true);
  });

  it('SALES：他人名下不可见（防遍历 ID 越权拿明文）', () => {
    expect(canReadPlainPhoneForCustomer(ROLE.SALES, 88, 9)).toBe(false);
  });

  it('SUPERVISOR：与自己名下、公共池可见；他人名下不可见', () => {
    expect(canReadPlainPhoneForCustomer(ROLE.SUPERVISOR, 9, 9)).toBe(true);
    expect(canReadPlainPhoneForCustomer(ROLE.SUPERVISOR, null, 9)).toBe(true);
    expect(canReadPlainPhoneForCustomer(ROLE.SUPERVISOR, 88, 9)).toBe(false);
  });
});
