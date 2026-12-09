/**
 * 应用级配置。全局唯一时区 Asia/Shanghai，所有容器均注入 TZ。
 * DB 存 DATETIME(3) 墙钟，API 传输 ISO 8601 +08:00。
 */

export const APP_CONFIG = {
  TIMEZONE: 'Asia/Shanghai',
  API_OFFSET: '+08:00',
  DEFAULT_PORT: 3000,
  DEFAULT_WS_PORT: 3001,
  DEFAULT_SCHEDULER_PORT: 3002,
  GLOBAL_PREFIX: '/api/v1',
  MIN_APP_VERSION: '2.1.0',
} as const;

export interface AppRuntimeConfig {
  readonly port: number;
  readonly wsPort: number;
  readonly schedulerPort: number;
  readonly globalPrefix: string;
  readonly timezone: string;
  readonly apiOffset: string;
  readonly minAppVersion: string;
  readonly metricsEnabled: boolean;
}

function readInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 从环境变量构造运行时配置；缺失项使用设计默认值。 */
export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppRuntimeConfig {
  return {
    port: readInt(env.APP_PORT, APP_CONFIG.DEFAULT_PORT),
    wsPort: readInt(env.WS_PORT, APP_CONFIG.DEFAULT_WS_PORT),
    schedulerPort: readInt(env.SCHEDULER_PORT, APP_CONFIG.DEFAULT_SCHEDULER_PORT),
    globalPrefix: env.APP_GLOBAL_PREFIX ?? APP_CONFIG.GLOBAL_PREFIX,
    timezone: env.TZ ?? APP_CONFIG.TIMEZONE,
    apiOffset: APP_CONFIG.API_OFFSET,
    minAppVersion: env.APP_MIN_VERSION ?? APP_CONFIG.MIN_APP_VERSION,
    metricsEnabled: (env.METRICS_ENABLED ?? 'true') === 'true',
  };
}
