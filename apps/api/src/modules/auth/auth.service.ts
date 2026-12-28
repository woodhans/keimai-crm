/**
 * 认证服务：argon2id 校验、access 2h / refresh 365d 旋转、登出黑名单。
 * 只从 sys_user 读取 pwd_hash（select:false，显式 addSelect），绝不回传客户端。
 */

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { Repository } from 'typeorm';
import { ERROR_CODE, ROLE, type Role } from '@keimai/shared';
import { loadJwtConfig, ttlToSeconds } from '../../config/jwt.config';
import { BizException } from '../../common/filters/biz.exception';
import { JwtAuthGuard, type AccessTokenPayload } from '../../common/guards/jwt-auth.guard';
import { SysUserEntity } from '../user/user.entity';
import type { LoginResponse, NonceResponse } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
    private readonly jwt: JwtService,
    private readonly authGuard: JwtAuthGuard,
  ) {}

  public async login(account: string, password: string): Promise<LoginResponse> {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.pwdHash')
      .where('u.account = :account', { account })
      .getOne();
    if (user === null || user.status !== 1) throw new BizException(ERROR_CODE.UNAUTHORIZED);

    let matched = false;
    try {
      matched = await argon2.verify(user.pwdHash, password);
    } catch {
      matched = false;
    }
    if (!matched) throw new BizException(ERROR_CODE.UNAUTHORIZED);

    return this.issue(user);
  }

  /** refresh 旋转：旧 refreshToken 的 tokenId 立即拉黑，再签发一对新令牌。 */
  public async refresh(refreshToken: string): Promise<LoginResponse> {
    const cfg = loadJwtConfig();
    let payload: AccessTokenPayload;
    try {
      payload = this.jwt.verify<AccessTokenPayload>(refreshToken, {
        secret: cfg.refreshSecret,
        issuer: cfg.issuer,
        audience: cfg.audience,
      });
    } catch {
      throw new BizException(ERROR_CODE.UNAUTHORIZED);
    }
    if (payload.type !== 'access') throw new BizException(ERROR_CODE.UNAUTHORIZED);
    // /auth/refresh 是 @Public()，不经过 JwtAuthGuard，必须显式自查黑名单，
    // 否则已登出 / 已旋转的 refreshToken 可无限重放。
    if (await this.authGuard.isRevoked(payload.tokenId)) {
      throw new BizException(ERROR_CODE.UNAUTHORIZED);
    }
    // 旋转：旧 tokenId 的 TTL 必须覆盖 refresh 的剩余寿命，不能只用 access 的 2h。
    await this.authGuard.revoke(payload.tokenId, ttlToSeconds(cfg.refreshTtl) || 31_536_000);

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (user === null || user.status !== 1) throw new BizException(ERROR_CODE.UNAUTHORIZED);
    return this.issue(user);
  }

  /** 报文签名 nonce：一次性随机值，绝不硬编码，仅登录后下发。 */
  public nonce(): NonceResponse {
    const cfg = loadJwtConfig();
    return {
      nonce: randomUUID(),
      info: cfg.nonceInfo,
      issuedAt: new Date().toISOString(),
    };
  }

  public async logout(tokenId: string): Promise<void> {
    const cfg = loadJwtConfig();
    // access/refresh 共用同一 tokenId：按两者较大值（refresh TTL）拉黑，
    // 否则 2h 后键过期，未过期的 refreshToken 仍可换新令牌。
    await this.authGuard.revoke(tokenId, ttlToSeconds(cfg.refreshTtl) || 31_536_000);
  }

  private issue(user: SysUserEntity): LoginResponse {
    const cfg = loadJwtConfig();
    const role: Role = user.role ?? ROLE.SALES;
    const tokenId = randomUUID();
    const base = {
      sub: user.id,
      account: user.account,
      role,
      supervisorId: user.supervisorId ?? null,
      tokenId,
      type: 'access' as const,
    };
    const accessToken = this.jwt.sign(base, {
      secret: cfg.accessSecret,
      expiresIn: cfg.accessTtl,
      issuer: cfg.issuer,
      audience: cfg.audience,
    });
    const refreshToken = this.jwt.sign(base, {
      secret: cfg.refreshSecret,
      expiresIn: cfg.refreshTtl,
      issuer: cfg.issuer,
      audience: cfg.audience,
    });
    return {
      accessToken,
      refreshToken,
      expiresIn: ttlToSeconds(cfg.accessTtl),
      user: { id: user.id, account: user.account, role },
    };
  }
}
