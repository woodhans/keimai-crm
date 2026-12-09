/**
 * 角色守卫：唯一判定入口 = shared roleAllows / ROLE_PERMISSION_SUPERSET。
 * ★ 禁止角色字符串序比较（'ADMIN' > 'SALES' 之类），避免 V1.0 权限回退。
 */

import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALL_ROLES, roleAllows, type Role } from '@keimai/shared';
import { ROLES_METADATA_KEY } from '../decorators/roles.decorator';
import { BizException } from '../filters/biz.exception';

export interface AuthenticatedUser {
  readonly id: number;
  readonly account: string;
  readonly role: Role;
  readonly supervisorId: number | null;
  readonly tokenId: string;
}

export interface AuthRequest {
  user?: AuthenticatedUser;
  headers: Record<string, unknown>;
  body: Record<string, unknown>;
  query: Record<string, unknown>;
  params: Record<string, string>;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  public canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<readonly Role[] | undefined>(
      ROLES_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (required === undefined || required.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const actor = request.user?.role;
    if (actor === undefined || !ALL_ROLES.includes(actor)) {
      throw new BizException(40101);
    }
    for (const need of required) {
      if (roleAllows(actor, need)) {
        return true;
      }
    }
    throw new BizException(40301);
  }
}
