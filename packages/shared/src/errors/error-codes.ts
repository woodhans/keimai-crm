/**
 * 全仓错误码唯一来源（V1.0 沿用 + V2.1 新增 + CH-13 新增）。
 * 后端 BizExceptionFilter、Web BizError、Android ApiError 共用同一份生成常量。
 * 消息使用 ASCII，中文语义见 JSDoc 与设计 §10.5 / §15.3.3。
 */

export const ERROR_CODE = {
  /** V1.0 沿用。 */
  OK: 0,
  UNAUTHORIZED: 40101,
  FORBIDDEN: 40301,
  NOT_FOUND: 40401,
  VERIFICATION_ALREADY_HANDLED: 40901,
  VERIFICATION_PENDING_EXISTS: 40902,
  DUPLICATE_PHONE_IMPORT_SKIPPED: 40903,
  VALIDATION_FAILED: 42201,
  RATE_LIMITED: 42901,
  INTERNAL_ERROR: 50001,

  /** V2.1 新增：数据范围。 */
  DATA_SCOPE_FORBIDDEN: 40302,

  /** V2.1 新增：冲突 40910~40920。 */
  CLAIM_CONFLICT: 40910,
  CLAIM_COOLDOWN_ACTIVE: 40911,
  CLAIM_POOL_LIMIT_REACHED: 40912,
  CALL_TOKEN_INVALID: 40913,
  THRESHOLD_SNAPSHOT_MISMATCH: 40914,
  SETTLEMENT_IRREVERSIBLE: 40915,
  FOLLOW_UP_ALREADY_EXISTS: 40916,
  UNCLAIMED_ALREADY_HANDLED: 40917,
  EXPORT_FREQUENCY_EXCEEDED: 40918,
  EXPORT_LINK_INVALID: 40919,
  LOW_CONFIDENCE_PENDING_REVIEW: 40920,

  /** V2.1 新增：校验 42202~42208。 */
  THRESHOLD_OUT_OF_RANGE: 42202,
  EXPORT_FORBIDDEN_FIELD: 42203,
  SYSTEM_TAG_IMMUTABLE: 42204,
  BIZ_TAG_INVALID: 42205,
  FOLLOW_UP_VALIDATION_FAILED: 42206,
  APP_VERSION_TOO_LOW: 42207,
  READ_ONLY_BASELINE_EDIT: 42208,

  /** V2.1 新增：限流与合规。 */
  DISTRIBUTED_LOCK_FAILED: 42902,
  PLAIN_EXPORT_DISABLED: 45101,

  /** CH-13 新增（§15.3.3）。 */
  PRIVATE_TEMPLATE_FORBIDDEN: 40303,
  PUBLIC_TEMPLATE_DELETE_FORBIDDEN: 40921,
  SYSTEM_DEFAULT_TEMPLATE_IMMUTABLE: 40922,
  TEMPLATE_ALREADY_DELETED: 40923,
  ATTACHMENT_LIMIT_EXCEEDED: 40924,
  SIGNED_URL_INVALID: 40925,
  TEMPLATE_MIGRATION_CONFLICT: 40926,
  PRIVATE_TEMPLATE_EXPORT_SCOPE: 40927,
  TEMPLATE_FORCE_OFFLINE: 40928,
  ATTACHMENT_EXT_FORBIDDEN: 42209,
  MAGIC_NUMBER_FAILED: 42210,
  ATTACHMENT_SIZE_EXCEEDED: 42211,
  DEPT_PARTITION_DISABLED: 42212,
  CONFIRMATION_REQUIRED: 42213,
  TEMPLATE_CONTENT_INVALID: 42214,
  ATTACHMENT_UPLOAD_RATE_LIMITED: 42903,
  EXCEPTION_FEATURE_DISABLED: 45102,

  /** CH-26 新增（KM-PRD-2026-005）：用户管理。 */
  DUPLICATE_ACCOUNT: 40930,

  /** CH-29 新增（个人中心 / 短信验证码）。 */
  PHONE_ALREADY_BOUND: 40931,
  OLD_PASSWORD_WRONG: 42215,
  PASSWORD_CONFIRM_MISMATCH: 42216,
  SMS_CODE_INVALID: 42217,
  SMS_CODE_EXPIRED: 42218,
  INVALID_PHONE: 42219,
  SMS_SEND_TOO_FREQUENT: 42904,
  SMS_SEND_FAILED: 50002,
} as const;

export type ErrorCode = (typeof ERROR_CODE)[keyof typeof ERROR_CODE];

/** 统一响应消息，全部 ASCII，避免三端各自维护文案表。 */
export const ERROR_MESSAGES: Readonly<Record<number, string>> = {
  0: 'ok',
  40101: 'Unauthorized or token expired',
  40301: 'Forbidden',
  40302: 'Data scope violation',
  40303: 'Private template access denied',
  40401: 'Resource not found',
  40901: 'Verification record already handled',
  40902: 'Customer has an unfinished verification record',
  40903: 'Duplicate phone number, import skipped',
  40910: 'Customer already claimed by another sales',
  40911: 'Claim blocked by cooldown',
  40912: 'Pool holding limit reached',
  40913: 'callToken invalid, expired, used or mismatched',
  40914: 'Threshold snapshot mismatch, possible tampering',
  40915: 'Settlement status is irreversible',
  40916: 'Follow-up already registered for this call',
  40917: 'Unclaimed call already handled or expired',
  40918: 'Export frequency exceeded, admin exemption required',
  40919: 'Export link expired or approval missing',
  40920: 'Low confidence record pending review, not counted',
  40921: 'Public template cannot be physically deleted',
  40922: 'System default template is immutable',
  40923: 'Template already logically deleted',
  40924: 'Attachment count or total size exceeded',
  40925: 'Signed URL expired or not issuable',
  40926: 'Template migration already executed or snapshot mismatch',
  40927: 'Private template export scope must be self',
  40928: 'Template force-offlined, cannot be enabled',
  42201: 'Validation failed',
  42202: 'Threshold out of range, expected integer 1-600',
  42203: 'Export field contains forbidden field',
  42204: 'System tag cannot be edited or deleted',
  42205: 'Business tag count, value or dictionary invalid',
  42206: 'Follow-up validation failed',
  42207: 'App version below minimum, report rejected',
  42208: 'Read-only L2 baseline snapshot cannot be edited',
  42209: 'Attachment extension not in whitelist',
  42210: 'Magic number verification failed',
  42211: 'Attachment size exceeded',
  42212: 'DEPT partition is not enabled',
  42213: 'Change reason or secondary confirmation missing',
  42214: 'Template title, content or type invalid',
  42901: 'Rate limited',
  42902: 'Distributed lock acquisition failed, retry',
  42903: 'Attachment upload rate limited',
  45101: 'Plain export special approval is disabled',
  45102: 'Exception feature is disabled by default',
  40930: 'Account already exists',
  40931: 'Phone number already bound to another account',
  42215: 'Old password is incorrect',
  42216: 'New password and confirmation do not match',
  42217: 'SMS code is incorrect',
  42218: 'SMS code expired or not sent',
  42219: 'Invalid phone number',
  42904: 'SMS code requested too frequently',
  50002: 'SMS send failed',
  50001: 'Internal server error',
} as const;

/** V1.0 沿用码，供兼容回归静态核对。 */
export const V1_ERROR_CODES: readonly ErrorCode[] = [
  ERROR_CODE.OK,
  ERROR_CODE.UNAUTHORIZED,
  ERROR_CODE.FORBIDDEN,
  ERROR_CODE.NOT_FOUND,
  ERROR_CODE.VERIFICATION_ALREADY_HANDLED,
  ERROR_CODE.VERIFICATION_PENDING_EXISTS,
  ERROR_CODE.DUPLICATE_PHONE_IMPORT_SKIPPED,
  ERROR_CODE.VALIDATION_FAILED,
  ERROR_CODE.RATE_LIMITED,
  ERROR_CODE.INTERNAL_ERROR,
] as const;

/** 判断码是否为成功。 */
export function isSuccessCode(code: number): boolean {
  return code === ERROR_CODE.OK;
}

/** 取消息，未知码回退到内部错误文案。 */
export function errorMessage(code: number): string {
  return (
    ERROR_MESSAGES[code] ?? ERROR_MESSAGES[ERROR_CODE.INTERNAL_ERROR] ?? 'Internal server error'
  );
}
