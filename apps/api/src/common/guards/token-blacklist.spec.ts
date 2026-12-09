/**
 * Token 黑名单：内存兜底 + Redis 跨进程一致性。
 * 用一个假 Redis 模拟两个进程共享同一存储，验证“A 进程登出、B 进程拒绝”。
 */

import { describe, expect, it, vi } from 'vitest';
import { InMemoryTokenBlacklist, RedisTokenBlacklist } from './token-blacklist';

class FakeRedis {
  public readonly store = new Map<string, number>();

  public async set(key: string, _value: string, _mode: string, ttl: number): Promise<'OK'> {
    this.store.set(key, Date.now() + ttl * 1000);
    return 'OK';
  }

  public async get(key: string): Promise<string | null> {
    const until = this.store.get(key);
    if (until === undefined) return null;
    if (until <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return '1';
  }
}

describe('InMemoryTokenBlacklist', () => {
  it('写入后可命中，过期后自动失效', async () => {
    vi.useFakeTimers();
    try {
      const list = new InMemoryTokenBlacklist();
      await list.add('t1', 60);
      expect(await list.has('t1')).toBe(true);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await list.has('t1')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RedisTokenBlacklist', () => {
  it('A 实例写入后 B 实例立即可见（跨进程吊销）', async () => {
    const redis = new FakeRedis();
    const processA = new RedisTokenBlacklist(redis as never);
    const processB = new RedisTokenBlacklist(redis as never);

    await processA.add('token-abc', 120);

    expect(await processB.has('token-abc')).toBe(true);
  });

  it('Redis 读写异常不抛出：写留本进程，读降级为未吊销', async () => {
    const broken = {
      set: vi.fn().mockRejectedValue(new Error('redis down')),
      get: vi.fn().mockRejectedValue(new Error('redis down')),
    };
    const list = new RedisTokenBlacklist(broken as never);

    await expect(list.add('t2', 60)).resolves.toBeUndefined();
    expect(await list.has('t2')).toBe(true); // 本进程兜底仍生效
    expect(await list.has('other')).toBe(false);
  });

  it('TTL 按秒写入并向下取整，最小 1 秒', async () => {
    const redis = new FakeRedis();
    const setSpy = vi.spyOn(redis, 'set');
    const list = new RedisTokenBlacklist(redis as never);
    await list.add('t3', 0.4);
    expect(setSpy).toHaveBeenCalledWith('km:token:blacklist:t3', '1', 'EX', 1);
  });
});
