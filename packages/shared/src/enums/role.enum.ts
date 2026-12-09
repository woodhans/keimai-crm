/**
 * 三级角色。V1.0 的 ADMIN / SALES 原样保留，SUPERVISOR 为新增角色。
 * 单一来源：本文件；SQL 与三端均引用此处取值，禁止各自硬编码字面量。
 */
export const ROLE = {
  ADMIN: 'ADMIN',
  SUPERVISOR: 'SUPERVISOR',
  SALES: 'SALES',
} as const;

export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ALL_ROLES: readonly Role[] = [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES] as const;

/**
 * 角色权限超集映射：ADMIN 包含 SUPERVISOR 与 SALES 的全部权限点，
 * SUPERVISOR 包含 SALES 的全部权限点。该映射保证 V1.0 ADMIN 既有权限不回退。
 */
export const ROLE_PERMISSION_SUPERSET: Readonly<Record<Role, readonly Role[]>> = {
  ADMIN: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  SUPERVISOR: [ROLE.SUPERVISOR, ROLE.SALES],
  SALES: [ROLE.SALES],
} as const;

/** V1.0 存量账号的两个合法取值，平滑升级时不改写。 */
export const V1_LEGACY_ROLES: readonly Role[] = [ROLE.ADMIN, ROLE.SALES] as const;

/**
 * 判断 actor 是否满足 required 所需的最小角色。
 * 依据 ROLE_PERMISSION_SUPERSET 的超集关系，不做字符串序比较。
 */
export function roleAllows(actor: Role, required: Role): boolean {
  return ROLE_PERMISSION_SUPERSET[actor].includes(required);
}

/** 数据范围：SALES 本人、SUPERVISOR 所辖、ADMIN 全量。 */
export const DATA_SCOPE = {
  SELF: 'SELF',
  SUPERVISED: 'SUPERVISED',
  ALL: 'ALL',
} as const;

export type DataScope = (typeof DATA_SCOPE)[keyof typeof DATA_SCOPE];

export const ROLE_DATA_SCOPE: Readonly<Record<Role, DataScope>> = {
  ADMIN: DATA_SCOPE.ALL,
  SUPERVISOR: DATA_SCOPE.SUPERVISED,
  SALES: DATA_SCOPE.SELF,
} as const;
