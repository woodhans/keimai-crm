/** 角色守卫矩阵：一律走 roleAllows/ROLE_PERMISSION_SUPERSET，禁止字符串序比较。 */

import { describe, expect, it } from 'vitest';
import { ROLE, roleAllows, ROLE_PERMISSION_SUPERSET } from '@keimai/shared';

describe('角色超集矩阵', () => {
  it('ADMIN 包含全部角色权限', () => {
    expect(roleAllows(ROLE.ADMIN, ROLE.ADMIN)).toBe(true);
    expect(roleAllows(ROLE.ADMIN, ROLE.SUPERVISOR)).toBe(true);
    expect(roleAllows(ROLE.ADMIN, ROLE.SALES)).toBe(true);
  });

  it('SUPERVISOR 含 SALES 但不含 ADMIN', () => {
    expect(roleAllows(ROLE.SUPERVISOR, ROLE.SALES)).toBe(true);
    expect(roleAllows(ROLE.SUPERVISOR, ROLE.ADMIN)).toBe(false);
  });

  it('SALES 仅本人角色', () => {
    expect(roleAllows(ROLE.SALES, ROLE.SALES)).toBe(true);
    expect(roleAllows(ROLE.SALES, ROLE.SUPERVISOR)).toBe(false);
    expect(roleAllows(ROLE.SALES, ROLE.ADMIN)).toBe(false);
  });

  it('V1.0 两角色原样保留在超集映射中', () => {
    expect(ROLE_PERMISSION_SUPERSET[ROLE.ADMIN]).toContain(ROLE.SALES);
    expect(ROLE_PERMISSION_SUPERSET[ROLE.SALES]).toEqual([ROLE.SALES]);
  });
});
