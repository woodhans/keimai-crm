/** 通话记录只读 API：主管/管理员在「沟通 → 通话」查看销售通话备注。 */

import { apiGet } from './client';

export interface CallSessionItem {
  readonly id: number;
  readonly customerId: number | null;
  readonly salesId: number;
  readonly direction: string;
  readonly dialAt: string;
  readonly callDateMs: number;
  readonly durationSec: number;
  readonly isValid: number;
  readonly thresholdSnapshotSec: number;
  readonly thresholdLevel: string;
  readonly belongMonth: string;
  readonly reasonCode: string | null;
  readonly queueType: string;
  readonly dataSource: string;
  readonly confidence: string;
  readonly reviewStatus: string;
  readonly isCountedPerformance: number;
  readonly ownershipValid: number;
  /** V2.3：实际拨打号码脱敏串；老记录为 null。 */
  readonly dialedPhoneMask: string | null;
  readonly note: string | null;
  readonly noteUpdatedAt: string | null;
  readonly noteUpdatedBy: number | null;
  readonly reportedAt: string;
}

/** 不带 page 参数时后端返回裸数组；limit 上限 200。 */
export function listCalls(limit = 200): Promise<readonly CallSessionItem[]> {
  return apiGet<readonly CallSessionItem[]>('/calls', { limit });
}
