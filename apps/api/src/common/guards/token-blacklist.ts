/**
 * Token 黑名单：登出 / refresh 旋转后的 tokenId 即时失效。
 *
 * ★ 为什么必须走 Redis：
 *   api-1 / ws-1 / scheduler 是同一镜像的三个进程，各自持有一份内存。
 *   内存实现只能让「执行登出的那个进程」生效，其余进程仍接受旧令牌，
 *   多实例部署下登出形同虚设（实测）。
 *
 * ★ 为什么保留本地 Map：
 *   Redis 不可用时不能让登出彻底失效；本进程内先兜底，
 *   同时保留 Redis 为跨进程唯一权威。
 *
 * 键：km:token:blacklist:{tokenId}，值为占位 '1'，靠 EX 过期自然清理，
 * 不做定时扫描（全仓零轮询）。
 */

import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../events/event-bus.service';

/** 注入令牌：guard / service 都按此 token 取同一个实例。 */
export const TOKEN_BLACKLIST = Symbol('TOKEN_BLACKLIST');

export const BLACKLIST_KEY_PREFIX = 'km:token:blacklist:';

export interface TokenBlacklist {
  has(tokenId: string): Promise<boolean>;
  add(tokenId: string, ttlSeconds: number): Promise<void>;
}

/** 单测与离线场景使用的内存实现；生产不注册。 */
@Injectable()
export class InMemoryTokenBlacklist implements TokenBlacklist {
  private readonly entries = new Map<string, number>();

  public async has(tokenId: string): Promise<boolean> {
    const until = this.entries.get(tokenId);
    if (until === undefined) return false;
    if (until <= Date.now()) {
      this.entries.delete(tokenId);
      return false;
    }
    return true;
  }

  public async add(tokenId: string, ttlSeconds: number): Promise<void> {
    this.entries.set(tokenId, Date.now() + ttlSeconds * 1000);
  }
}

@Injectable()
export class RedisTokenBlacklist implements TokenBlacklist {
  private readonly logger = new Logger(RedisTokenBlacklist.name);
  /** Redis 故障时的本进程兜底；不代表跨进程一致。 */
  private readonly local = new Map<string, number>();

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  public async has(tokenId: string): Promise<boolean> {
    if (this.hitLocal(tokenId)) return true;
    try {
      const value = await this.redis.get(`${BLACKLIST_KEY_PREFIX}${tokenId}`);
      return value !== null;
    } catch (error) {
      this.logger.warn(
        `blacklist read failed, fallback to local only: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  public async add(tokenId: string, ttlSeconds: number): Promise<void> {
    const ttl = Math.max(1, Math.trunc(ttlSeconds));
    this.local.set(tokenId, Date.now() + ttl * 1000);
    try {
      await this.redis.set(`${BLACKLIST_KEY_PREFIX}${tokenId}`, '1', 'EX', ttl);
    } catch (error) {
      this.logger.warn(
        `blacklist write failed, only local instance revoked: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private hitLocal(tokenId: string): boolean {
    const until = this.local.get(tokenId);
    if (until === undefined) return false;
    if (until <= Date.now()) {
      this.local.delete(tokenId);
      return false;
    }
    return true;
  }
}
