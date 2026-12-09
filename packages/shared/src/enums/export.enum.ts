/**
 * 导出枚举与字段白名单（硬拦截 42203）。
 * 单一来源：本文件。申请保存与文件生成两处都会调用 assertExportFieldsSafe。
 */

export const EXPORT_TYPE = {
  COMM_RECORD: 'COMM_RECORD',
  CUSTOMER_PROFILE: 'CUSTOMER_PROFILE',
  DASHBOARD_SNAPSHOT: 'DASHBOARD_SNAPSHOT',
} as const;
export type ExportType = (typeof EXPORT_TYPE)[keyof typeof EXPORT_TYPE];

export const EXPORT_FORMAT = {
  XLSX: 'XLSX',
  CSV: 'CSV',
} as const;
export type ExportFormat = (typeof EXPORT_FORMAT)[keyof typeof EXPORT_FORMAT];

export const EXPORT_REQUEST_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  VOID: 'VOID',
  EXPIRED: 'EXPIRED',
} as const;
export type ExportRequestStatus =
  (typeof EXPORT_REQUEST_STATUS)[keyof typeof EXPORT_REQUEST_STATUS];

export const EXPORT_TASK_STATUS = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
} as const;
export type ExportTaskStatus = (typeof EXPORT_TASK_STATUS)[keyof typeof EXPORT_TASK_STATUS];

/**
 * 绝对禁止出现在任何导出字段 / 列表 / 外发日志中的字段。
 * 覆盖手机号密文、盲索引、手机号明文、口令哈希、会话与签名材料、
 * 密钥材料，以及模板附件对象键、存储桶、文件头、摘要、签名 URL 与内网路径。
 */
export const EXPORT_FORBIDDEN_FIELDS: readonly string[] = [
  'phone_enc',
  'phone_hash',
  'phonePlain',
  'phone_plain',
  'pwd_hash',
  'signNonce',
  'jwt',
  'accessToken',
  'refreshToken',
  'aesKey',
  'hmacKey',
  'kmsKey',
  'minio_object_key',
  'object_key',
  'minio_bucket',
  'magic_number',
  'checksum',
  'signedUrl',
  'signatureUrl',
  'internalPath',
  'attachmentBinary',
  'previewUrl',
] as const;

/** 沟通记录导出允许字段。手机号唯一允许形式为脱敏号 phoneMask。 */
export const EXPORT_COMM_RECORD_FIELDS: readonly string[] = [
  'dialAt',
  'direction',
  'customerName',
  'salesName',
  'durationSec',
  'thresholdSnapshotSec',
  'thresholdLevel',
  'is_valid',
  'data_source',
  'confidence',
  'dedup_key',
  'reasonCode',
  'queueType',
  'reviewStatus',
  'summary',
  'intention',
  'nextFollowAt',
  'createdBy',
  'createdAt',
  'updatedAt',
  'bizTags',
  'systemTags',
  'phoneMask',
  'template_id',
  'template_title',
  'template_type',
  'template_scope',
  'template_source_badge',
  'template_is_system_default',
  'template_resolved_text',
  'attachment_manifest',
] as const;

/** 客户资料导出允许字段（全部标签 + 最近回流 + 累计有效通话）。 */
export const EXPORT_CUSTOMER_PROFILE_FIELDS: readonly string[] = [
  'name',
  'wechatId',
  'remark',
  'company',
  'title',
  'source',
  'phoneMask',
  'ownerId',
  'poolStatus',
  'poolReturnSeq',
  'last_return_reason_code',
  'systemTags',
  'bizTags',
  'cumulativeValidCalls',
  'lastFollowAt',
] as const;

/** 附件清单仅允许此三项，不含二进制、链接与内网路径。 */
export const EXPORT_ATTACHMENT_MANIFEST_FIELDS: readonly string[] = [
  'fileName',
  'fileExt',
  'fileSize',
] as const;

/** 命中禁用字段时抛出的错误码，见 errors/error-codes.ts。 */
export const EXPORT_FORBIDDEN_FIELD_ERROR_CODE = 42203 as const;

/**
 * 校验字段集合；命中任一禁用字段立即抛出 42203。
 * @throws Error 附带 code=42203 的业务错误
 */
export function assertExportFieldsSafe(fields: readonly string[]): void {
  for (const field of fields) {
    if (EXPORT_FORBIDDEN_FIELDS.includes(field)) {
      const error = new Error('Export field is forbidden') as Error & { code: number };
      error.code = EXPORT_FORBIDDEN_FIELD_ERROR_CODE;
      throw error;
    }
  }
}
