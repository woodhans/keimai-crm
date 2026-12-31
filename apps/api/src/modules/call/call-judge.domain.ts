/**
 * 通话判定领域逻辑（纯函数，无 Nest / DB 依赖）。
 *
 * 口径（设计 §2.3 M4 / §4 B3）：
 *  1. 有效 = 接通时长 >= 签发时固化的阈值秒（29/30/31 临界：>= 即有效）
 *  2. VOICEMAIL_IVR（QUEUE_TYPE.EXCLUDED）与 NETWORK_ERROR（QUEUE_TYPE.EXCEPTION）
 *     不进有效通话的分子/分母
 *  3. 低置信度 / 待复核记录不入绩效
 *  4. is_valid 在入账时一次性固化，此后永不重算；本模块只负责"第一次算出什么"
 */

import {
  CONFIDENCE,
  QUEUE_TYPE,
  REVIEW_STATUS,
  type Confidence,
  type QueueType,
  type ReviewStatus,
} from '@keimai/shared';

export interface JudgeCallInput {
  readonly durationSec: number;
  /** callToken 台账里的快照值，绝不取当前阈值配置。 */
  readonly thresholdSnapshotSec: number;
  readonly queueType: QueueType;
  readonly confidence: Confidence;
  readonly reviewStatus: ReviewStatus;
  /** 通话发生时业务员是否拥有该客户。 */
  readonly ownershipValid: boolean;
  /** MISSED 一律无效。 */
  readonly missed?: boolean;
}

export interface JudgeCallResult {
  readonly isValid: boolean;
  readonly isCountedPerformance: number;
  readonly reasonCode: string | null;
}

/** 不进接通率分子/分母的队列类型（IVR / 网络异常）。 */
export function isExcludedFromRate(queueType: QueueType): boolean {
  return queueType === QUEUE_TYPE.EXCLUDED || queueType === QUEUE_TYPE.EXCEPTION;
}

/**
 * 计算一次入账判定。**仅用于首次入账**；持久化后任何配置变化都不得重算。
 */
export function judgeCall(input: JudgeCallInput): JudgeCallResult {
  if (isExcludedFromRate(input.queueType)) {
    return {
      isValid: false,
      isCountedPerformance: 0,
      reasonCode: input.queueType === QUEUE_TYPE.EXCLUDED ? 'VOICEMAIL_IVR' : 'NETWORK_ERROR',
    };
  }
  if (input.missed === true) {
    return { isValid: false, isCountedPerformance: 0, reasonCode: 'MISSED' };
  }
  // CH-65：通话有效性只由「是否接通 + 时长 >= 签发阈值」决定。
  // 业务员拨打公共池客户（owner_id 为空）时 ownershipValid 恒为 0，若继续以归属拦截，
  // 即使通话 56 秒 / 71 秒也会被判无效，与用户口径「超过 30 秒即有效」冲突。
  // ownershipValid 仍落库留痕供审计，不再作为 isValid / isCountedPerformance 门槛。
  void input.ownershipValid;

  // 临界：durationSec == thresholdSnapshotSec 判为有效（30/30 → true）。
  const valid = input.durationSec >= input.thresholdSnapshotSec;
  if (!valid) {
    return { isValid: false, isCountedPerformance: 0, reasonCode: 'BELOW_THRESHOLD' };
  }

  const pendingReview =
    input.confidence === CONFIDENCE.LOW ||
    input.reviewStatus === REVIEW_STATUS.PENDING ||
    input.reviewStatus === REVIEW_STATUS.REJECTED;

  return {
    isValid: true,
    isCountedPerformance: pendingReview ? 0 : 1,
    reasonCode: pendingReview ? 'LOW_CONFIDENCE' : null,
  };
}

/** 由拨号时刻（epoch ms）计算归属月，Asia/Shanghai 固定 +08:00。 */
export function belongMonthOf(callDateMs: number): string {
  const shifted = new Date(callDateMs + 8 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}
