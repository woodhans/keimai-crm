/**
 * DataScope 拦截器：把角色映射到查询范围，**前端传的 ownerId 一律忽略**。
 * SALES=SELF(owner_id=:me)、SUPERVISOR=SUPERVISED(sys_user.supervisor_id=:me)、ADMIN=ALL。
 * 纯函数 dataScopeFor 供单测直接验证三角色矩阵，不依赖 Nest 运行时。
 */

import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import {
  DATA_SCOPE,
  PERMISSION,
  ROLE_DATA_SCOPE,
  permissionAllows,
  type DataScope,
  type Role,
} from '@keimai/shared';
import { BizException } from '../filters/biz.exception';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { AuthRequest } from '../guards/roles.guard';

export interface ScopeClause {
  readonly scope: DataScope;
  /** 仅 SELF / SUPERVISED 有值；ADMIN 恒 null。 */
  readonly ownerId: number | null;
  /** SQL WHERE 片段，参数统一用 :me 绑定，禁止字符串拼接。 */
  readonly sql: string;
}

/** 三角色 → 查询范围，唯一实现。 */
export function dataScopeFor(role: Role, userId: number): ScopeClause {
  const scope = ROLE_DATA_SCOPE[role];
  if (scope === DATA_SCOPE.SELF) {
    return { scope, ownerId: userId, sql: 'owner_id = :me' };
  }
  if (scope === DATA_SCOPE.SUPERVISED) {
    return {
      scope,
      ownerId: userId,
      sql: 'owner_id IN (SELECT id FROM sys_user WHERE supervisor_id = :me)',
    };
  }
  return { scope, ownerId: null, sql: '1 = 1' };
}

/** 明文手机号权限：仅 ADMIN，且调用方必须自行写 sys_operation_log。 */
export function canReadPlainPhone(role: Role): boolean {
  return permissionAllows(role, PERMISSION.CUSTOMER_READ_PLAIN_PHONE);
}

export interface ScopedRequest extends AuthRequest {
  dataScope?: ScopeClause;
}

@Injectable()
export class DataScopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  public intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ScopedRequest>();
    // ★ 公开端点（登录/刷新/nonce/health）没有认证用户，**不可**按 DataScope 拦截：
    //   拦截器不像 Guard 那样自动识别 @Public()，若在此抛 401 会让登录接口永远
    //   返回 "Unauthorized or token expired"（服务端真实启动时暴露）。
    //   公开端点不设 dataScope —— 它们本就不查业务数据表。
    const isPublic =
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true;
    if (isPublic) {
      return next.handle().pipe(tap(() => undefined));
    }
    if (request.user === undefined) throw new BizException(40101);
    request.dataScope = dataScopeFor(request.user.role, request.user.id);
    // ★ 前端传的 ownerId / owner_id 一律忽略，防止越权窥探他人客户。
    delete request.body.ownerId;
    delete request.body.owner_id;
    delete request.query.ownerId;
    delete request.query.owner_id;
    return next.handle().pipe(tap(() => undefined));
  }
}
