/**
 * Redis 7 Sentinel 配置。会话 / Token 黑名单、分布式锁、km:events Pub/Sub、
 * 看板增量 Hash、频次限流共用同一组 Sentinel 节点。
 * 全部定时任务以 Redis 锁选主，客户端零轮询。
 */

export interface SentinelEndpoint {
  readonly host: string;
  readonly port: number;
}

/** 一期单机 / 二期 Sentinel 双轨；默认 single。与 database.config 的 DeployMode 同形。 */
export type RedisDeployMode = 'single' | 'cluster';

export interface RedisConfig {
  readonly mode: RedisDeployMode;
  /** single 下恒为 []（绝不用 undefined）；cluster 下为 3 个 Sentinel。 */
  readonly sentinels: readonly SentinelEndpoint[];
  /** single 下为直连 host/port。 */
  readonly host: string;
  readonly port: number;
  readonly name: string;
  readonly password: string;
  readonly db: number;
  readonly eventChannel: string;
  readonly claimLockPrefix: string;
  readonly claimLockTtlMs: number;
  readonly dashboardKeyPrefix: string;
  readonly schedulerLockPrefix: string;
}

function readInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 构造 Sentinel 连接配置。 */
export function loadRedisConfig(env: NodeJS.ProcessEnv = process.env): RedisConfig {
  const mode: RedisDeployMode = env.DEPLOY_MODE === 'cluster' ? 'cluster' : 'single';
  const sentinels: SentinelEndpoint[] =
    mode === 'single'
      ? []
      : [1, 2, 3].map((index) => ({
          host: env[`REDIS_SENTINEL_${index}_HOST`] ?? `redis-sentinel-${index}`,
          port: readInt(env[`REDIS_SENTINEL_${index}_PORT`], 26379),
        }));

  return {
    mode,
    sentinels,
    // ★ 两态都必须提供 host/port 与 name：event-bus.service.ts / redis-lock.service.ts
    //   读取 eventChannel、claimLockPrefix 等字段，single 下不得缺失。
    host: env.REDIS_HOST ?? 'redis-master',
    port: readInt(env.REDIS_PORT, 6379),
    name: env.REDIS_MASTER_NAME ?? 'keimai-master',
    password: env.REDIS_PASSWORD ?? '',
    db: 0,
    eventChannel: env.REDIS_EVENT_CHANNEL ?? 'km:events',
    claimLockPrefix: 'km:lock:claim:',
    claimLockTtlMs: 3000,
    dashboardKeyPrefix: 'km:dash:',
    schedulerLockPrefix: 'km:lock:scheduler:',
  };
}

/** ioredis 连接选项（Sentinel 模式）。 */
export function createRedisConnectionOptions(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> {
  const config = loadRedisConfig(env);
  if (config.mode === 'single') {
    return {
      host: config.host,
      port: config.port,
      password: config.password,
      db: config.db,
      enableReadyCheck: true,
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    };
  }
  return {
    sentinels: config.sentinels.map((item) => ({ host: item.host, port: item.port })),
    name: config.name,
    password: config.password,
    db: config.db,
    enableReadyCheck: true,
    maxRetriesPerRequest: 3,
    lazyConnect: false,
  };
}
