/** Redis 分布式锁 SET NX PX。抢领/结算复用；不使用任何定时器轮询。 */

import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../events/event-bus.service';
import { loadRedisConfig } from '../../config/redis.config';

@Injectable()
export class RedisLockService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** 成功返回 true；锁已存在返回 false。value 为随机 token，释放时校验防误删。 */
  public async acquire(key: string, ttlMs: number, token: string): Promise<boolean> {
    const result = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
    return result === 'OK';
  }

  public async release(key: string, token: string): Promise<void> {
    const lua =
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
    await this.redis.eval(lua, 1, key, token);
  }

  public claimLockKey(customerId: number): string {
    return `${loadRedisConfig().claimLockPrefix}${customerId}`;
  }
}
