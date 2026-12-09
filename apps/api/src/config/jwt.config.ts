/**
 * JWT 与报文签名配置。
 * access 2h / refresh 7d，refresh 旋转 + Redis 黑名单即时失效（V1.0 沿用）。
 * 报文签名 nonce 由登录后 GET /auth/nonce 下发、刷新时轮换，绝不硬编码。
 */

export interface JwtConfig {
  readonly accessSecret: string;
  readonly refreshSecret: string;
  readonly accessTtl: string;
  readonly refreshTtl: string;
  readonly issuer: string;
  readonly audience: string;
  readonly nonceInfo: string;
  readonly aesKey: string;
  readonly hmacKey: string;
  readonly kmsKeyId: string;
}

export const SIGNING_INFO = 'km/call-report/v2.1' as const;

/** 构造 JWT / 加密材料配置；所有密钥都来自环境，源码无内建值。 */
export function loadJwtConfig(env: NodeJS.ProcessEnv = process.env): JwtConfig {
  return {
    accessSecret: env.JWT_ACCESS_SECRET ?? '',
    refreshSecret: env.JWT_REFRESH_SECRET ?? '',
    accessTtl: env.JWT_ACCESS_TTL ?? '2h',
    refreshTtl: env.JWT_REFRESH_TTL ?? '7d',
    issuer: 'keimai-crm',
    audience: 'keimai-clients',
    nonceInfo: SIGNING_INFO,
    aesKey: env.AES_KEY ?? '',
    hmacKey: env.HMAC_KEY ?? '',
    kmsKeyId: env.KMS_KEY_ID ?? '',
  };
}

/** 把 '2h' / '7d' / '30m' / '45s' 解析成秒；无法解析返回 0，由调用方兜底。 */
export function ttlToSeconds(ttl: string): number {
  const matched = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (matched === null) return 0;
  const amount = Number.parseInt(matched[1]!, 10);
  const unit = matched[2] as 's' | 'm' | 'h' | 'd';
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[unit];
  return amount * multiplier;
}

/** 启动时校验必需密钥；缺失直接失败，禁止回落到硬编码值。 */
export function assertSecretsPresent(config: JwtConfig): void {
  const required: ReadonlyArray<readonly [string, string]> = [
    ['JWT_ACCESS_SECRET', config.accessSecret],
    ['JWT_REFRESH_SECRET', config.refreshSecret],
    ['AES_KEY', config.aesKey],
    ['HMAC_KEY', config.hmacKey],
  ];
  for (const [name, value] of required) {
    if (value.length === 0 || value === 'CHANGE_ME') {
      throw new Error(`${name} must be provided by the environment`);
    }
  }
}
