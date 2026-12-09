/**
 * 话术模板枚举（CH-13 / R-D / R-F）。
 * 模板事件只有 template.changed 与 template.ownership_transferred 两个。
 * 本模块不产生任何浏览、停留、打开次数、时长、完成率或排序类行为数据。
 */

export const TEMPLATE_SCOPE = {
  PUBLIC: 'PUBLIC',
  PRIVATE: 'PRIVATE',
} as const;
export type TemplateScope = (typeof TEMPLATE_SCOPE)[keyof typeof TEMPLATE_SCOPE];

export const TEMPLATE_PARTITION = {
  /** 本迭代唯一启用值。 */
  GLOBAL: 'GLOBAL',
  /** 预留，写入返回 42212。 */
  DEPT: 'DEPT',
} as const;
export type TemplatePartition = (typeof TEMPLATE_PARTITION)[keyof typeof TEMPLATE_PARTITION];

/** V1.0 三类，一字不改、不扩容。 */
export const TEMPLATE_TYPE = {
  VERIFY: 'VERIFY',
  INTRO: 'INTRO',
  INTENT: 'INTENT',
} as const;
export type TemplateType = (typeof TEMPLATE_TYPE)[keyof typeof TEMPLATE_TYPE];

export const ALL_TEMPLATE_TYPES: readonly TemplateType[] = [
  TEMPLATE_TYPE.VERIFY,
  TEMPLATE_TYPE.INTRO,
  TEMPLATE_TYPE.INTENT,
] as const;

export const TEMPLATE_STATUS = {
  DRAFT: 'DRAFT',
  ENABLED: 'ENABLED',
  DISABLED: 'DISABLED',
  ARCHIVED: 'ARCHIVED',
  DELETED: 'DELETED',
} as const;
export type TemplateStatus = (typeof TEMPLATE_STATUS)[keyof typeof TEMPLATE_STATUS];

/**
 * R-D 离职移交状态机。
 * NONE 本人持有 -> PENDING_ADMIN 待 ADMIN 处置 -> ADMIN_CUSTODY 代管
 * -> ASSIGNED 已指派（含指派 SALES / SUPERVISOR，仍归个人私有域）。
 * 公开为 PUBLIC 时不进入 ASSIGNED，由 scope 与 is_system_default=0 表达。
 */
export const TRANSFER_STATUS = {
  NONE: 'NONE',
  PENDING_ADMIN: 'PENDING_ADMIN',
  ADMIN_CUSTODY: 'ADMIN_CUSTODY',
  ASSIGNED: 'ASSIGNED',
} as const;
export type TransferStatus = (typeof TRANSFER_STATUS)[keyof typeof TRANSFER_STATUS];

/** tpl_change_log.action 取值（含 R-D 新增的三项）。 */
export const TEMPLATE_ACTION = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  ENABLE: 'ENABLE',
  DISABLE: 'DISABLE',
  FORCE_OFFLINE: 'FORCE_OFFLINE',
  SET_DEFAULT: 'SET_DEFAULT',
  ARCHIVE: 'ARCHIVE',
  ATTACH_ADD: 'ATTACH_ADD',
  ATTACH_REMOVE: 'ATTACH_REMOVE',
  MIGRATE: 'MIGRATE',
  ROLLBACK: 'ROLLBACK',
  PRIVATE_CLEANUP: 'PRIVATE_CLEANUP',
  /** R-D 新增。 */
  OWNERSHIP_TRANSFER: 'OWNERSHIP_TRANSFER',
  ASSIGN: 'ASSIGN',
  PUBLISH: 'PUBLISH',
} as const;
export type TemplateAction = (typeof TEMPLATE_ACTION)[keyof typeof TEMPLATE_ACTION];

export const TEMPLATE_SOURCE_BADGE = {
  PUBLIC: 'PUBLIC',
  MINE: 'MINE',
} as const;
export type TemplateSourceBadge =
  (typeof TEMPLATE_SOURCE_BADGE)[keyof typeof TEMPLATE_SOURCE_BADGE];

/** R-55 五档取值优先级（从高到低）。 */
export const SELECTION_REASON = {
  MANUAL_SESSION_ONLY: 'MANUAL_SESSION_ONLY',
  PRIVATE_DEFAULT: 'PRIVATE_DEFAULT',
  PUBLIC_DEFAULT: 'PUBLIC_DEFAULT',
  SYSTEM_DEFAULT_FALLBACK: 'SYSTEM_DEFAULT_FALLBACK',
  NO_MATCH: 'NO_MATCH',
} as const;
export type SelectionReason = (typeof SELECTION_REASON)[keyof typeof SELECTION_REASON];

export const ATTACHMENT_CATEGORY = {
  DOC: 'DOC',
  IMAGE: 'IMAGE',
  AUDIO_VIDEO: 'AUDIO_VIDEO',
  PRESENTATION: 'PRESENTATION',
} as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORY)[keyof typeof ATTACHMENT_CATEGORY];

/** 扩展名白名单（小写，不含点）。可执行文件、脚本、压缩包、网页一律禁止。 */
export const ATTACHMENT_EXT_WHITELIST: readonly string[] = [
  'pdf',
  'doc',
  'docx',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'mp3',
  'mp4',
  'm4a',
  'wav',
  'ppt',
  'pptx',
] as const;

export const MAGIC_CHECK = {
  PASS: 'PASS',
  FAIL: 'FAIL',
} as const;
export type MagicCheck = (typeof MAGIC_CHECK)[keyof typeof MAGIC_CHECK];

export const ATTACHMENT_STATUS = {
  ACTIVE: 'ACTIVE',
  DELETED: 'DELETED',
} as const;
export type AttachmentStatus = (typeof ATTACHMENT_STATUS)[keyof typeof ATTACHMENT_STATUS];

export const GRANT_TYPE = {
  OWNER_SHARE: 'OWNER_SHARE',
  ADMIN_AUDIT: 'ADMIN_AUDIT',
} as const;
export type GrantType = (typeof GRANT_TYPE)[keyof typeof GRANT_TYPE];

export const GRANT_STATUS = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;
export type GrantStatus = (typeof GRANT_STATUS)[keyof typeof GRANT_STATUS];

export const VARIABLE_WARNING = {
  VAR_MISSING: 'VAR_MISSING',
  UNKNOWN_VAR: 'UNKNOWN_VAR',
} as const;
export type VariableWarning = (typeof VARIABLE_WARNING)[keyof typeof VARIABLE_WARNING];

/**
 * 模板事件白名单由 events/event-catalog.ts 单一来源定义，此处不重复声明常量。
 * 只读访问不写业务表、不发事件、不进看板。
 */
