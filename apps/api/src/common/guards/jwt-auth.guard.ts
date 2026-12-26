/**
 * JWT 守卫：access 2h / refresh 7d 旋转；登出把 tokenId 写入 Redis 黑名单即时失效。
 * 密钥只从 jwt.config 读取，构造期断言；无硬编码回退。
 */

import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { loadJwtConfig } from '../../config/jwt.config';
import { ALL_ROLES, type Role } from '@keimai/shared';
import { BizException } from '../filters/biz.exception';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { TOKEN_BLACKLIST, type TokenBlacklist } from './token-blacklist';
import type { AuthRequest, AuthenticatedUser } from './roles.guard';

export interface AccessTokenPayload {
  readonly sub: number;
  readonly account: string;
  readonly role: Role;
  readonly supervisorId: number | null;
  readonly tokenId: string;
  readonly type: 'access';
}

/** 兼容既有导入路径；实现与注入令牌统一收敛在 token-blacklist.ts。 */
export { InMemoryTokenBlacklist, TOKEN_BLACKLIST, type TokenBlacklist } from './token-blacklist';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    // TokenBlacklist 是 interface（编译后为 Object），NestJS 无法按类型解析，
    // 必须用 @Inject 显式指向容器中的具体 provider。
    // provider 由 @Global() CommonModule 统一提供（Redis 实现），
    // 全进程只此一份，杜绝 AuthModule / AppModule 各注册一份导致吊销不生效。
    @Inject(TOKEN_BLACKLIST)
    private readonly blacklist: TokenBlacklist,
    private readonly reflector: Reflector,
  ) {}

  public async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector?.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    ) {
      return true;
    }
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const header = request.headers.authorization;
    const raw = typeof header === 'string' ? header : '';
    const token = raw.startsWith('Bearer ') ? raw.slice(7).trim() : '';
    const actor = token.length === 0 ? null : await this.verifyAccessToken(token);
    if (actor === null) throw new BizException(40101);
    request.user = actor;
    return true;
  }

  /**
   * HTTP 与 WebSocket 共用的唯一 access token 校验入口（CH-52 / issues/013）。
   * 统一 secret / issuer / audience / 角色白名单 / Redis 黑名单，禁止 WS 另写一套解析。
   * 任何校验失败返回 null（fail-closed），由调用方决定抛 40101 或断开 socket。
   */
  public async verifyAccessToken(token: string): Promise<AuthenticatedUser | null> {
    let payload: AccessTokenPayload;
    try {
      payload = this.jwt.verify<AccessTokenPayload>(token, {
        secret: loadJwtConfig().accessSecret,
        issuer: 'keimai-crm',
        audience: 'keimai-clients',
      });
    } catch {
      return null;
    }
    if (payload.type !== 'access' || !ALL_ROLES.includes(payload.role)) {
      return null;
    }
    if (await this.blacklist.has(payload.tokenId)) {
      return null;
    }
    return {
      id: payload.sub,
      account: payload.account,
      role: payload.role,
      supervisorId: payload.supervisorId,
      tokenId: payload.tokenId,
    };
  }

  /** 吊销 tokenId；ttl 应覆盖该令牌的剩余有效期（access 2h / refresh 7d）。 */
  public async revoke(tokenId: string, ttlSeconds = 7200): Promise<void> {
    await this.blacklist.add(tokenId, ttlSeconds);
  }

  /** 供 @Public() 端点（refresh）自查：公开路由不会经过守卫，必须显式查黑名单。 */
  public async isRevoked(tokenId: string): Promise<boolean> {
    return this.blacklist.has(tokenId);
  }
}
