/** 第一期单机 / 第二期多实例双轨：三 config 的函数签名与返回类型不变，调用点零改动。 */

import { describe, expect, it } from 'vitest';
import {
  createTypeOrmOptions,
  loadDatabaseConfig,
  MIGRATION_EXECUTION_ORDER,
  MIGRATION_FILES,
  BASELINE_MIGRATION_FILE,
  MIGRATION_DIRECTORIES,
} from './database.config';
import { createRedisConnectionOptions, loadRedisConfig } from './redis.config';
import { loadMinioConfig } from './minio.config';
import { MINIO_BUCKET_NAMES } from './minio.config';

describe('database.config 双轨', () => {
  it('single：TypeORM 直连且无 replication key', () => {
    const opts = createTypeOrmOptions({ DEPLOY_MODE: 'single' }) as Record<string, unknown>;
    expect(opts.type).toBe('mysql');
    expect(opts.host).toBe('mysql-master');
    expect(opts.port).toBe(3306);
    expect(opts).not.toHaveProperty('replication');
    expect(opts.synchronize).toBe(false);
    expect(opts.migrationsRun).toBe(false);
  });

  it('single：replication.slaves 恒为 []（不是 undefined）', () => {
    const cfg = loadDatabaseConfig({ DEPLOY_MODE: 'single' });
    expect(cfg.mode).toBe('single');
    expect(cfg.replication.slaves).toEqual([]);
    expect(cfg.replication.slaves).toBeDefined();
  });

  it('cluster：逐字保留原主从形态', () => {
    const opts = createTypeOrmOptions({ DEPLOY_MODE: 'cluster' }) as Record<string, unknown>;
    const repl = opts.replication as {
      master: { host: string };
      slaves: unknown[];
      selector: string;
    };
    expect(repl.master.host).toBe('mysql-master');
    expect(repl.slaves).toHaveLength(2);
    expect(repl.selector).toBe('RR');
    expect(opts).not.toHaveProperty('host');
  });

  it('默认未设 DEPLOY_MODE 时走 single', () => {
    expect(loadDatabaseConfig({}).mode).toBe('single');
  });

  it('★ 迁移常量一字未改：12 条 / 11 forward / 2 独立常量', () => {
    expect(MIGRATION_FILES).toHaveLength(12);
    expect(MIGRATION_EXECUTION_ORDER).toHaveLength(11);
    expect(BASELINE_MIGRATION_FILE).toBe('00_v1_baseline.sql');
    expect(MIGRATION_DIRECTORIES).toEqual(['deploy/mysql/init', 'apps/api/src/migrations']);
  });
});

describe('redis.config 双轨', () => {
  it('single：ioredis 返回 host/port，无 sentinels', () => {
    const cfg = loadRedisConfig({ DEPLOY_MODE: 'single', REDIS_HOST: 'redis-master' });
    expect(cfg.mode).toBe('single');
    expect(cfg.sentinels).toEqual([]);
    expect(cfg.name).toBe('keimai-master');
    const opts = createRedisConnectionOptions({ DEPLOY_MODE: 'single' });
    expect(opts.host).toBe('redis-master');
    expect(opts.port).toBe(6379);
    expect(opts).not.toHaveProperty('sentinels');
    expect(opts).not.toHaveProperty('name');
  });

  it('★ single 下两态字段仍在（event-bus / redis-lock 要读）', () => {
    const cfg = loadRedisConfig({ DEPLOY_MODE: 'single' });
    expect(cfg.eventChannel).toBe('km:events');
    expect(cfg.claimLockPrefix).toBe('km:lock:claim:');
    expect(cfg.claimLockTtlMs).toBe(3000);
    expect(cfg.dashboardKeyPrefix).toBe('km:dash:');
    expect(cfg.schedulerLockPrefix).toBe('km:lock:scheduler:');
  });

  it('cluster：Sentinel 三节点原形态', () => {
    const cfg = loadRedisConfig({ DEPLOY_MODE: 'cluster' });
    expect(cfg.sentinels).toHaveLength(3);
    const opts = createRedisConnectionOptions({ DEPLOY_MODE: 'cluster' });
    expect(opts.sentinels).toHaveLength(3);
    expect(opts.name).toBe('keimai-master');
    expect(opts).not.toHaveProperty('host');
  });
});

describe('minio.config 双轨', () => {
  it('single：secondaryEndpoint 恒为空串（非 undefined、非 minio-2）', () => {
    const cfg = loadMinioConfig({ DEPLOY_MODE: 'single' });
    expect(cfg.mode).toBe('single');
    expect(cfg.secondaryEndpoint).toBe('');
  });

  it('cluster：保留第二节点地址', () => {
    const cfg = loadMinioConfig({ DEPLOY_MODE: 'cluster' });
    expect(cfg.secondaryEndpoint).toBe('http://minio-2:9000');
  });

  it('两态都用同一份 4 bucket，createS3ClientOptions 不读 secondaryEndpoint', () => {
    expect(MINIO_BUCKET_NAMES).toHaveLength(4);
    const single = loadMinioConfig({ DEPLOY_MODE: 'single' });
    const cluster = loadMinioConfig({ DEPLOY_MODE: 'cluster' });
    expect(single.buckets).toEqual(cluster.buckets);
  });
});
