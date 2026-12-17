/**
 * B1 权限点单一来源（系统设计 §2.3 / §7.1）。
 * 只收拢散落的权限字符串，**不新增语义**；角色关系一律复用 shared role.enum 的
 * ROLE_PERMISSION_SUPERSET / roleAllows，**禁止字符串序比较**。
 */

import { ROLE, roleAllows, type Role } from '../enums/role.enum';

/** 全仓权限点。字面量保持设计文档中的命名，不做大小写规范化。 */
export const PERMISSION = {
  USER_MANAGE: 'user:manage',

  CUSTOMER_IMPORT: 'customer:import',
  CUSTOMER_CLAIM: 'customer:claim',
  CUSTOMER_ASSIGN: 'customer:assign',
  CUSTOMER_RECYCLE: 'customer:recycle',
  CUSTOMER_READ_PLAIN_PHONE: 'customer:read:plain_phone',

  RETURN_READ: 'return:read',

  TAG_DICT_WRITE: 'tag:dict:write',
  TAG_SYSTEM_WRITE: 'tag:system:write',
  TAG_BIZ_WRITE: 'tag:biz:write',
  FOLLOW_UP_WRITE: 'follow_up:write',

  THRESHOLD_L2_WRITE: 'threshold:l2:write',
  THRESHOLD_L3_WRITE: 'threshold:l3:write',
  THRESHOLD_READ: 'threshold:read',
  THRESHOLD_AUDIT_READ: 'threshold:audit:read',

  CALL_TOKEN: 'call:token',
  CALL_REPORT: 'call:report',
  CALL_READ_ALL: 'call:read:all',
  CALL_READ_DEPT: 'call:read:dept',
  CALL_READ_OWN: 'call:read:own',

  PERFORMANCE_RULE_WRITE: 'performance:rule:write',
  PERFORMANCE_CONFIRM: 'performance:confirm',
  PERFORMANCE_PAY: 'performance:pay',
  PERFORMANCE_NEW_VERSION: 'performance:new_version',
  PERFORMANCE_READ_ALL: 'performance:read:all',
  PERFORMANCE_READ_DEPT: 'performance:read:dept',
  PERFORMANCE_READ_OWN: 'performance:read:own',

  DASHBOARD_READ_ALL: 'dashboard:read:all',
  DASHBOARD_READ_DEPT: 'dashboard:read:dept',

  TEMPLATE_PUBLIC_WRITE: 'template:public:write',
  TEMPLATE_PRIVATE_WRITE: 'template:private:write',
  TEMPLATE_ATTACHMENT_WRITE: 'template:attachment:write',
  TEMPLATE_AUDIT_READ: 'template:audit:read',
  TEMPLATE_EXPORT: 'template:export',
} as const;

export type Permission = (typeof PERMISSION)[keyof typeof PERMISSION];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSION) as Permission[];

/**
 * 每个权限点的**最小**角色。超集关系由 roleAllows 推导：
 * ADMIN 天然拥有 SUPERVISOR/SALES 的全部权限，SUPERVISOR 天然拥有 SALES 的全部权限。
 * 标注 ⚠️ 的SUPERVISOR 权限沿用设计文档的「代操作留痕」语义，不改变角色超集。
 */
export const PERMISSION_MIN_ROLE: Readonly<Record<Permission, Role>> = {
  [PERMISSION.USER_MANAGE]: ROLE.ADMIN,

  [PERMISSION.CUSTOMER_IMPORT]: ROLE.ADMIN,
  [PERMISSION.CUSTOMER_CLAIM]: ROLE.SALES,
  [PERMISSION.CUSTOMER_ASSIGN]: ROLE.ADMIN,
  [PERMISSION.CUSTOMER_RECYCLE]: ROLE.ADMIN,
  [PERMISSION.CUSTOMER_READ_PLAIN_PHONE]: ROLE.ADMIN,

  [PERMISSION.RETURN_READ]: ROLE.SUPERVISOR,

  [PERMISSION.TAG_DICT_WRITE]: ROLE.ADMIN,
  [PERMISSION.TAG_SYSTEM_WRITE]: ROLE.ADMIN,
  [PERMISSION.TAG_BIZ_WRITE]: ROLE.SALES,
  [PERMISSION.FOLLOW_UP_WRITE]: ROLE.SALES,

  [PERMISSION.THRESHOLD_L2_WRITE]: ROLE.ADMIN,
  [PERMISSION.THRESHOLD_L3_WRITE]: ROLE.ADMIN,
  [PERMISSION.THRESHOLD_READ]: ROLE.SALES,
  [PERMISSION.THRESHOLD_AUDIT_READ]: ROLE.ADMIN,

  [PERMISSION.CALL_TOKEN]: ROLE.SALES,
  [PERMISSION.CALL_REPORT]: ROLE.SALES,
  [PERMISSION.CALL_READ_ALL]: ROLE.ADMIN,
  [PERMISSION.CALL_READ_DEPT]: ROLE.SUPERVISOR,
  [PERMISSION.CALL_READ_OWN]: ROLE.SALES,

  [PERMISSION.PERFORMANCE_RULE_WRITE]: ROLE.ADMIN,
  [PERMISSION.PERFORMANCE_CONFIRM]: ROLE.ADMIN,
  [PERMISSION.PERFORMANCE_PAY]: ROLE.ADMIN,
  [PERMISSION.PERFORMANCE_NEW_VERSION]: ROLE.ADMIN,
  [PERMISSION.PERFORMANCE_READ_ALL]: ROLE.ADMIN,
  [PERMISSION.PERFORMANCE_READ_DEPT]: ROLE.SUPERVISOR,
  [PERMISSION.PERFORMANCE_READ_OWN]: ROLE.SALES,

  [PERMISSION.DASHBOARD_READ_ALL]: ROLE.ADMIN,
  [PERMISSION.DASHBOARD_READ_DEPT]: ROLE.SUPERVISOR,

  [PERMISSION.TEMPLATE_PUBLIC_WRITE]: ROLE.SUPERVISOR,
  [PERMISSION.TEMPLATE_PRIVATE_WRITE]: ROLE.SALES,
  [PERMISSION.TEMPLATE_ATTACHMENT_WRITE]: ROLE.SALES,
  [PERMISSION.TEMPLATE_AUDIT_READ]: ROLE.ADMIN,
  [PERMISSION.TEMPLATE_EXPORT]: ROLE.ADMIN,
} as const;

/** 按角色超集判定权限；与 RolesGuard 使用同一套 roleAllows，杜绝两套口径。 */
export function permissionAllows(actor: Role, permission: Permission): boolean {
  return roleAllows(actor, PERMISSION_MIN_ROLE[permission]);
}

/**
 * 客户明细级「明文手机号」可见性（归属感知）。
 *
 * 背景：CUSTOMER_READ_PLAIN_PHONE 权限点的最小角色仍是 ADMIN（拨号/导出等写场景不变）；
 * 但后台「查看客户详情」允许销售对**自己名下**与**公共池**客户直接看明文（不用脱敏），
 * 以便联系客户。为避免销售遍历客户 ID 拿到他人名下明文（越权），必须叠加归属判定：
 *
 * - ADMIN：全量可见；
 * - SALES / SUPERVISOR：仅公共池（ownerId=null）或自己名下（ownerId=当前用户）可见；
 *   他人名下客户仅可见脱敏资料，明文不下发。
 *
 * ★ 与拨号归属边界（call-token.service）同口径；调用方仍需自行写审计日志。
 */
export function canReadPlainPhoneForCustomer(
  role: Role,
  ownerId: number | null,
  currentUserId: number,
): boolean {
  if (permissionAllows(role, PERMISSION.CUSTOMER_READ_PLAIN_PHONE)) return true;
  return ownerId === null || ownerId === currentUserId;
}
