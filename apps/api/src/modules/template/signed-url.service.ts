/**
 * 附件短时效签名 URL（应用层 HMAC）。只下发带 token 的 API URL，
 * object_key / bucket / 内网路径绝不出现在响应里；token 30 分钟过期，一次性绑定附件 id 与访问人。
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { loadJwtConfig } from '../../config/jwt.config';

export const SIGNED_URL_TTL_SEC = 30 * 60;

@Injectable()
export class SignedUrlService {
  /** 二次校验 scope 与 owner；拒绝返回 null，不泄露附件是否存在。 */
  public sign(
    attachmentId: number,
    scopeSnapshot: string,
    ownerSnapshot: number | null,
    actorId: number,
    actorRole: string,
    ttlSec = SIGNED_URL_TTL_SEC,
  ): string | null {
    if (scopeSnapshot === 'PRIVATE' && ownerSnapshot !== actorId && actorRole !== 'ADMIN') {
      return null;
    }
    const expires = Math.floor(Date.now() / 1000) + ttlSec;
    const payload = `${attachmentId}:${actorId}:${expires}`;
    const token = createHmac('sha256', loadJwtConfig().hmacKey).update(payload).digest('hex');
    return `/api/v1/templates/attachments/${attachmentId}/download?expires=${expires}&token=${token}`;
  }

  /** 下载端点校验签名；时序安全比较，过期返回 false。 */
  public verify(attachmentId: number, actorId: number, expires: number, token: string): boolean {
    if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) return false;
    const payload = `${attachmentId}:${actorId}:${expires}`;
    const expected = createHmac('sha256', loadJwtConfig().hmacKey).update(payload).digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(token, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
