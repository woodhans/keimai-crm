/** CH-26 用户管理权限守卫单测（KM-PRD-2026-005 §2.2 矩阵）。 */

import { describe, expect, it } from 'vitest';
import { ROLE } from '@keimai/shared';
import { canWriteUser, isUserVisible } from './user-scope';

const admin = { id: 1, role: ROLE.ADMIN };
const sup = { id: 10, role: ROLE.SUPERVISOR };
const sales = { id: 20, role: ROLE.SALES };

const targetSup = { role: ROLE.SUPERVISOR, supervisorId: null };
const targetSalesOfSup = { role: ROLE.SALES, supervisorId: 10 };
const targetSalesOfOther = { role: ROLE.SALES, supervisorId: 99 };
const targetSalesNoSup = { role: ROLE.SALES, supervisorId: null };

describe('isUserVisible — 权限守卫矩阵', () => {
  it('ADMIN 可见所有主管 + 业务员', () => {
    expect(isUserVisible(admin, targetSup)).toBe(true);
    expect(isUserVisible(admin, targetSalesOfSup)).toBe(true);
    expect(isUserVisible(admin, targetSalesOfOther)).toBe(true);
    expect(canWriteUser(admin, targetSup)).toBe(true);
  });

  it('SUPERVISOR 仅可见所辖业务员，不可见主管/他人业务员/自己', () => {
    expect(isUserVisible(sup, targetSalesOfSup)).toBe(true);
    expect(isUserVisible(sup, targetSup)).toBe(false);
    expect(isUserVisible(sup, targetSalesOfOther)).toBe(false);
    expect(isUserVisible(sup, targetSalesNoSup)).toBe(false);
    expect(isUserVisible(sup, { role: ROLE.SUPERVISOR, supervisorId: 10 })).toBe(false);
  });

  it('SALES 不可见任何账号', () => {
    expect(isUserVisible(sales, targetSalesOfSup)).toBe(false);
    expect(isUserVisible(sales, targetSalesOfOther)).toBe(false);
    expect(canWriteUser(sales, targetSalesOfSup)).toBe(false);
  });

  it('写权限与可见范围一致（不可读即不可写）', () => {
    for (const [actor, target] of [
      [sup, targetSalesOfSup],
      [sup, targetSalesOfOther],
      [sales, targetSalesOfSup],
      [admin, targetSup],
    ] as const) {
      expect(canWriteUser(actor, target)).toBe(isUserVisible(actor, target));
    }
  });
});
