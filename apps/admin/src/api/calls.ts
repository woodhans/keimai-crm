/** 通话记录只读 API：主管/管理员在「沟通 → 通话」查看销售通话备注与统计。 */

import { apiGet, apiPostVoid } from './client';

export interface CallSessionItem {
  readonly id: number;
  readonly customerId: number | null;
  readonly salesId: number;
  /** CH-54：归属业务员姓名。 */
  readonly salesName?: string | null;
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
  /** CH-56：录音是否已入库，有则提供鉴权播放地址。 */
  readonly hasRecording?: boolean;
  readonly recordingUrl?: string | null;
  readonly reportedAt: string;
}

/** CH-54：沟通记录筛选条件（时间范围 + 业务员）。 */
export interface CallListQuery {
  readonly customerId?: number;
  readonly salesId?: number;
  readonly fromMs?: number;
  readonly toMs?: number;
}

export interface CallStats {
  readonly total: number;
  readonly valid: number;
  readonly invalid: number;
}

/** 不带 page 参数时后端返回裸数组；limit 上限 200。 */
export function listCalls(query: CallListQuery = {}, limit = 200): Promise<readonly CallSessionItem[]> {
  return apiGet<readonly CallSessionItem[]>('/calls', { ...query, limit });
}

/** CH-76：编辑单条通话备注（与 APP 共用同一接口）。 */
export function updateCallNote(callSessionId: number, note: string): Promise<void> {
  return apiPostVoid(`/calls/${callSessionId}/note`, { note });
}

/** CH-54：与列表同源筛选的沟通统计。 */
export function listCallStats(query: CallListQuery = {}): Promise<CallStats> {
  return apiGet<CallStats>('/calls/stats', { ...query });
}
