/**
 * R-21 回流原因内置枚举。全员不可编辑 / 删除 / 停用。
 * 文案模板仅在此处以文档形式固化（中文原文见设计 §10.1）：
 *   未接通类       -> 「{业务员姓名}没有打通」
 *   已接通未达标类 -> 「因{原因名称}原因{业务员姓名}未达到有效沟通」
 *   任务回收       -> 「任务回收」
 *   账号停用回收   -> 「账号停用回收」
 * 姓名取真实姓名，同名时附工号后 4 位（Q-20）。
 */

export const RETURN_REASON_CODE = {
  NOT_CONNECTED: 'NOT_CONNECTED',
  BUSY: 'BUSY',
  REJECTED: 'REJECTED',
  EMPTY_NUMBER: 'EMPTY_NUMBER',
  POWERED_OFF: 'POWERED_OFF',
  DURATION_SHORT: 'DURATION_SHORT',
  CALLBACK_LATER: 'CALLBACK_LATER',
  NO_VALID_COMM: 'NO_VALID_COMM',
  /** 排除队列：不触发回流、不进接通率分子分母。 */
  VOICEMAIL_IVR: 'VOICEMAIL_IVR',
  /** 异常队列：不触发回流、不计无效触达、不计接通率。 */
  NETWORK_ERROR: 'NETWORK_ERROR',
} as const;

export type ReturnReasonCode = (typeof RETURN_REASON_CODE)[keyof typeof RETURN_REASON_CODE];

export const ALL_RETURN_REASON_CODES: readonly ReturnReasonCode[] = [
  RETURN_REASON_CODE.NOT_CONNECTED,
  RETURN_REASON_CODE.BUSY,
  RETURN_REASON_CODE.REJECTED,
  RETURN_REASON_CODE.EMPTY_NUMBER,
  RETURN_REASON_CODE.POWERED_OFF,
  RETURN_REASON_CODE.DURATION_SHORT,
  RETURN_REASON_CODE.CALLBACK_LATER,
  RETURN_REASON_CODE.NO_VALID_COMM,
  RETURN_REASON_CODE.VOICEMAIL_IVR,
  RETURN_REASON_CODE.NETWORK_ERROR,
] as const;

/** 不回流、不计无效触达的原因码（R-9 / R-21，本轮不变）。 */
export const NON_RETURN_REASON_CODES: readonly ReturnReasonCode[] = [
  RETURN_REASON_CODE.VOICEMAIL_IVR,
  RETURN_REASON_CODE.NETWORK_ERROR,
] as const;

/** 系统标签内置枚举，DB 只存实例，结构级不可编辑删除。 */
export const SYSTEM_TAG_CODE = {
  RETURN_NOT_CONNECTED: 'RETURN_NOT_CONNECTED',
  RETURN_DURATION_SHORT: 'RETURN_DURATION_SHORT',
  TASK_RECLAIM: 'TASK_RECLAIM',
  ACCOUNT_DISABLE_RECLAIM: 'ACCOUNT_DISABLE_RECLAIM',
} as const;
export type SystemTagCode = (typeof SYSTEM_TAG_CODE)[keyof typeof SYSTEM_TAG_CODE];

export const SYSTEM_TAG_SOURCE_TYPE = {
  POOL_RETURN: 'POOL_RETURN',
  TASK_RECLAIM: 'TASK_RECLAIM',
  ACCOUNT_DISABLE: 'ACCOUNT_DISABLE',
} as const;
export type SystemTagSourceType =
  (typeof SYSTEM_TAG_SOURCE_TYPE)[keyof typeof SYSTEM_TAG_SOURCE_TYPE];

export const SYSTEM_TAG_FOLLOW_UP = {
  PENDING: 'PENDING',
  FOLLOWED: 'FOLLOWED',
} as const;
export type SystemTagFollowUp = (typeof SYSTEM_TAG_FOLLOW_UP)[keyof typeof SYSTEM_TAG_FOLLOW_UP];

/**
 * R-B 回流即时化：INSTANT 是本迭代唯一产生的触发类型。
 * AUTO_N 仅为历史数据兼容保留，不再产生新记录；超限升级流程已废止。
 */
export const TRIGGER_TYPE = {
  INSTANT: 'INSTANT',
  TASK_RECLAIM: 'TASK_RECLAIM',
  ACCOUNT_DISABLE: 'ACCOUNT_DISABLE',
  /** 已废止的旧口径，仅用于读取历史行。 */
  AUTO_N: 'AUTO_N',
} as const;
export type TriggerType = (typeof TRIGGER_TYPE)[keyof typeof TRIGGER_TYPE];

export const ACTIVE_TRIGGER_TYPES: readonly TriggerType[] = [
  TRIGGER_TYPE.INSTANT,
  TRIGGER_TYPE.TASK_RECLAIM,
  TRIGGER_TYPE.ACCOUNT_DISABLE,
] as const;

/** 判断原因码是否触发回流（排除类与异常类恒不触发）。 */
export function triggersPoolReturn(code: ReturnReasonCode): boolean {
  return !NON_RETURN_REASON_CODES.includes(code);
}
