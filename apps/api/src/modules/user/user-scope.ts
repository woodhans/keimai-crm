/**
 * CH-26 用户管理数据范围规则（纯函数，可单测）。
 * KM-PRD-2026-005 §2.2 权限守卫矩阵的代码化：
 * - ADMIN：全量（主管 + 业务员）
 * - SUPERVISOR：仅 supervisor_id=自己 的业务员
 * - SALES：无
 */

import { ROLE, type Role } from '@keimai/shared';

export interface ScopedUser {
  readonly role: Role;
  readonly supervisorId: number | null;
}

/** 目标账号是否在 actor 的可见范围内（列表过滤 + 写操作校验共用）。 */
export function isUserVisible(actor: { id: number; role: Role }, target: ScopedUser): boolean {
  if (actor.role === ROLE.ADMIN) return true;
  if (actor.role === ROLE.SUPERVISOR) {
    return target.role === ROLE.SALES && target.supervisorId === actor.id;
  }
  return false;
}

/** actor 是否可写目标账号（SUPERVISOR 仅所辖业务员，SALES 永不）。 */
export function canWriteUser(actor: { id: number; role: Role }, target: ScopedUser): boolean {
  return isUserVisible(actor, target);
}
