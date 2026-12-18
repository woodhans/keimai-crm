/** 明文手机号可见性：所有已登录角色在客户详情均可见完整号码（2026-12-18 产品口径）。 */
import { describe, expect, it } from 'vitest';
import { ROLE } from '../enums/role.enum';
import { canReadPlainPhoneForCustomer } from './permission.constant';

describe('canReadPlainPhoneForCustomer（客户详情明文可见）', () => {
  it('ADMIN / SUPERVISOR / SALES 任意归属均可见明文', () => {
    for (const role of [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES]) {
      expect(canReadPlainPhoneForCustomer(role, 999, 9)).toBe(true); // 他人名下
      expect(canReadPlainPhoneForCustomer(role, 9, 9)).toBe(true); // 自己名下
      expect(canReadPlainPhoneForCustomer(role, null, 9)).toBe(true); // 公共池
    }
  });
});
