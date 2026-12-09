/** 标签分层与跟进登记枚举。单一来源：本文件。 */

export const VALUE_TYPE = {
  NONE: 'NONE',
  TEXT: 'TEXT',
} as const;
export type ValueType = (typeof VALUE_TYPE)[keyof typeof VALUE_TYPE];

/** 业务标签实例：移除是逻辑留痕，不是物理删除。 */
export const BIZ_TAG_STATUS = {
  ACTIVE: 'ACTIVE',
  REMOVED: 'REMOVED',
} as const;
export type BizTagStatus = (typeof BIZ_TAG_STATUS)[keyof typeof BIZ_TAG_STATUS];

export const INTENTION = {
  HIGH: 'HIGH',
  MID: 'MID',
  LOW: 'LOW',
  NONE: 'NONE',
} as const;
export type Intention = (typeof INTENTION)[keyof typeof INTENTION];

export const OWNERSHIP_ACTION = {
  CLAIM: 'CLAIM',
  ASSIGN: 'ASSIGN',
  RECLAIM: 'RECLAIM',
  POOL_RETURN: 'POOL_RETURN',
  ACCOUNT_DISABLE: 'ACCOUNT_DISABLE',
} as const;
export type OwnershipAction = (typeof OWNERSHIP_ACTION)[keyof typeof OWNERSHIP_ACTION];

/** 跟进记录必填：小结 >= 10 字、意向必填、业务标签 >= 1 且 <= 5。 */
export const FOLLOW_UP_SUMMARY_MIN_LENGTH = 10 as const;
export const FOLLOW_UP_BIZ_TAG_MIN_COUNT = 1 as const;
export const FOLLOW_UP_BIZ_TAG_MAX_COUNT = 5 as const;
