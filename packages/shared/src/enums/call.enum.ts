/** 通话采集相关枚举。单一来源：本文件。 */

export const CALL_DIRECTION = {
  OUTGOING: 'OUTGOING',
  INCOMING: 'INCOMING',
  MISSED: 'MISSED',
} as const;
export type CallDirection = (typeof CALL_DIRECTION)[keyof typeof CALL_DIRECTION];

export const DATA_SOURCE = {
  CALLLOG_ANDROID: 'CALLLOG_ANDROID',
  APP_TIMER_ANDROID: 'APP_TIMER_ANDROID',
  /** 预留采集源，本迭代不启用。 */
  CDR: 'CDR',
} as const;
export type DataSource = (typeof DATA_SOURCE)[keyof typeof DATA_SOURCE];

export const CONFIDENCE = {
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
} as const;
export type Confidence = (typeof CONFIDENCE)[keyof typeof CONFIDENCE];

export const REVIEW_STATUS = {
  NONE: 'NONE',
  PENDING: 'PENDING',
  PASSED: 'PASSED',
  REJECTED: 'REJECTED',
} as const;
export type ReviewStatus = (typeof REVIEW_STATUS)[keyof typeof REVIEW_STATUS];

export const QUEUE_TYPE = {
  NORMAL: 'NORMAL',
  /** 语音信箱 / IVR：不回流、不进接通率分子分母。 */
  EXCLUDED: 'EXCLUDED',
  /** 网络异常：不回流、不计无效触达、不计接通率。 */
  EXCEPTION: 'EXCEPTION',
  PENDING_CLAIM: 'PENDING_CLAIM',
} as const;
export type QueueType = (typeof QUEUE_TYPE)[keyof typeof QUEUE_TYPE];

export const CALL_TOKEN_STATUS = {
  ISSUED: 'ISSUED',
  REPORTED: 'REPORTED',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED',
} as const;
export type CallTokenStatus = (typeof CALL_TOKEN_STATUS)[keyof typeof CALL_TOKEN_STATUS];

export const UNCLAIMED_STATUS = {
  PENDING_CLAIM: 'PENDING_CLAIM',
  CLAIMED: 'CLAIMED',
  VOID: 'VOID',
} as const;
export type UnclaimedStatus = (typeof UNCLAIMED_STATUS)[keyof typeof UNCLAIMED_STATUS];

/**
 * 待复核的低置信度记录在复核通过前 is_counted_performance 恒为 0。
 */
export const REVIEW_QUEUE_REASON = {
  LOW_CONFIDENCE: 'LOW_CONFIDENCE',
  CHECKSUM_CONFLICT: 'CHECKSUM_CONFLICT',
  TIME_ANOMALY: 'TIME_ANOMALY',
  DUP_SUSPECT: 'DUP_SUSPECT',
} as const;
export type ReviewQueueReason = (typeof REVIEW_QUEUE_REASON)[keyof typeof REVIEW_QUEUE_REASON];
