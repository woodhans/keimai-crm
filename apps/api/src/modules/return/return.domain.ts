/**
 * 回流状态机（MG2，R-B 即时化）。纯函数，零 I/O，便于全分支单测。
 *
 * 铁律：
 *  1. 单次无效触达即回流 —— 无 N 门槛、无月上限、无人工工单；
 *  2. 24h 冷却**仅约束回流来源业务员**，他人可立即抢领；
 *  3. VOICEMAIL_IVR / NETWORK_ERROR 不回流、不计无效触达、不计接通率。
 */

import {
  NON_RETURN_REASON_CODES,
  RETURN_REASON_CODE,
  SYSTEM_TAG_CODE,
  SYSTEM_TAG_SOURCE_TYPE,
  TRIGGER_TYPE,
  type ReturnReasonCode,
  type SystemTagCode,
  type TriggerType,
} from '@keimai/shared';

export const COOLDOWN_HOURS = 24;
export const COOLDOWN_MS = COOLDOWN_HOURS * 60 * 60 * 1000;

/** 原因码 → 系统标签内置码。未接通类归一，时长短独立。 */
const NOT_CONNECTED_CODES: readonly ReturnReasonCode[] = [
  RETURN_REASON_CODE.NOT_CONNECTED,
  RETURN_REASON_CODE.BUSY,
  RETURN_REASON_CODE.REJECTED,
  RETURN_REASON_CODE.EMPTY_NUMBER,
  RETURN_REASON_CODE.POWERED_OFF,
];

/** 判断该原因是否触发回流（排除 VOICEMAIL_IVR / NETWORK_ERROR）。 */
export function shouldReturn(reasonCode: ReturnReasonCode): boolean {
  return !NON_RETURN_REASON_CODES.includes(reasonCode);
}

/** 是否计为无效触达（与回流判定同口径）。 */
export function isInvalidTouch(reasonCode: ReturnReasonCode): boolean {
  return shouldReturn(reasonCode);
}

/** 本迭代唯一主动产生的触发类型；历史兼容值不新写。 */
export function activeTrigger(reasonCode: ReturnReasonCode): TriggerType {
  return shouldReturn(reasonCode) ? TRIGGER_TYPE.INSTANT : TRIGGER_TYPE.AUTO_N;
}

/** 原因码 → 系统标签码。 */
export function systemTagCodeFor(reasonCode: ReturnReasonCode): SystemTagCode {
  if (reasonCode === RETURN_REASON_CODE.DURATION_SHORT) {
    return SYSTEM_TAG_CODE.RETURN_DURATION_SHORT;
  }
  return SYSTEM_TAG_CODE.RETURN_NOT_CONNECTED;
}

/** 文案快照：{业务员姓名}没有打通 / 因{原因名称}原因{业务员姓名}未达到有效沟通。 */
export function systemTagContent(
  reasonCode: ReturnReasonCode,
  salesName: string,
  reasonName: string,
): string {
  if (NOT_CONNECTED_CODES.includes(reasonCode)) {
    return `${salesName}没有打通`;
  }
  return `因${reasonName}原因${salesName}未达到有效沟通`;
}

/** 冷却判定：只对来源业务员生效；他人恒 true（立即可抢）。 */
export function cooldownAllows(
  actorId: number,
  returnFromSalesId: number | null,
  lastReturnedAt: Date | null,
  nowMs: number,
  cooldownMs: number = COOLDOWN_MS,
): boolean {
  if (returnFromSalesId === null || lastReturnedAt === null) return true;
  if (actorId !== returnFromSalesId) return true;
  return nowMs >= lastReturnedAt.getTime() + cooldownMs;
}

/** 回流序号 = 库内已有最大序号 + 1；单次即回流，无阈值。 */
export function nextReturnSeq(currentSeq: number): number {
  return currentSeq + 1;
}

/** 归属月 YYYY-MM（Asia/Shanghai 墙钟由调用方保证）。 */
export function belongMonth(at: Date): string {
  const y = at.getFullYear();
  const m = `${at.getMonth() + 1}`.padStart(2, '0');
  return `${y}-${m}`;
}

/** 系统标签来源类型：回流恒 POOL_RETURN。 */
export const RETURN_SYSTEM_TAG_SOURCE = SYSTEM_TAG_SOURCE_TYPE.POOL_RETURN;
