/** 角色装饰器：required 必须是 shared ROLE 中的最小角色，由 RolesGuard 用 roleAllows 判定。 */

import { SetMetadata } from '@nestjs/common';
import { ROLE, type Role } from '@keimai/shared';

export const ROLES_METADATA_KEY = 'km:required-roles';

export function RequireRoles(...roles: readonly Role[]): MethodDecorator & ClassDecorator {
  const values = roles.length > 0 ? roles : [ROLE.ADMIN];
  return SetMetadata(ROLES_METADATA_KEY, values);
}
