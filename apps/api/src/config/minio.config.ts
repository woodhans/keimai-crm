/**
 * 自建 MinIO 配置。四个 bucket 级隔离，全部不出公网；
 * 前端与 APP 只能拿短时效签名 URL，永不拿到 object_key / bucket / 内网路径。
 */

/** 一期单机 secondaryEndpoint 恒为空串（绝不用 undefined）；二期保持原值。 */
export type MinioDeployMode = 'single' | 'cluster';

export interface MinioConfig {
  readonly mode: MinioDeployMode;
  readonly endpoint: string;
  readonly secondaryEndpoint: string;
  readonly accessKey: string;
  readonly secretKey: string;
  readonly useSSL: boolean;
  readonly forcePathStyle: boolean;
  readonly buckets: {
    readonly import: string;
    readonly evidence: string;
    readonly export: string;
    readonly template: string;
  };
  readonly exportObjectTtlHours: number;
  readonly templateSignedUrlTtlSec: number;
}

export const MINIO_BUCKET_NAMES: readonly string[] = [
  'keimai-import',
  'keimai-evidence',
  'keimai-export',
  'keimai-template',
] as const;

/** 构造 MinIO 客户端配置。 */
export function loadMinioConfig(env: NodeJS.ProcessEnv = process.env): MinioConfig {
  const endpoint = env.MINIO_ENDPOINT ?? 'http://minio-1:9000';
  const mode: MinioDeployMode = env.DEPLOY_MODE === 'cluster' ? 'cluster' : 'single';
  return {
    mode,
    endpoint,
    // single 下恒 ''（不是 undefined、也不是默认 minio-2 地址，一期该主机不存在）。
    secondaryEndpoint:
      mode === 'single' ? '' : (env.MINIO_INTERNAL_ENDPOINT_2 ?? 'http://minio-2:9000'),
    accessKey: env.MINIO_ACCESS_KEY ?? '',
    secretKey: env.MINIO_SECRET_KEY ?? '',
    useSSL: endpoint.startsWith('https://'),
    forcePathStyle: true,
    buckets: {
      import: env.MINIO_BUCKET_IMPORT ?? 'keimai-import',
      evidence: env.MINIO_BUCKET_EVIDENCE ?? 'keimai-evidence',
      export: env.MINIO_BUCKET_EXPORT ?? 'keimai-export',
      template: env.MINIO_BUCKET_TEMPLATE ?? 'keimai-template',
    },
    exportObjectTtlHours: Number.parseInt(env.MINIO_EXPORT_OBJECT_TTL_HOURS ?? '24', 10),
    templateSignedUrlTtlSec: 300,
  };
}

/** 构造 S3 兼容客户端选项。 */
export function createS3ClientOptions(
  env: NodeJS.ProcessEnv = process.env,
): Record<string, unknown> {
  const config = loadMinioConfig(env);
  return {
    endpoint: config.endpoint,
    region: 'us-east-1',
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    tls: config.useSSL,
  };
}
