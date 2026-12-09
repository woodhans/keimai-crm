/**
 * B2 回流留痕 REST 封装（GET /returns，只读）。
 * TODO: ReturnRecord 目前只在后端 pool-return-record.entity.ts，待进入 shared 后改 import type。
 */

import { apiGet } from './client';

export interface ReturnRecord {
  readonly id: number;
  readonly customerId: number;
  readonly poolReturnSeq: number;
  readonly returnedAt: string;
  readonly returnReasonCode: string;
  readonly returnReasonName: string;
  readonly returnFromSalesId: number;
  readonly returnFromSalesName: string;
  readonly triggerType: string;
  readonly invalidTouchCount: number;
  readonly systemTagContent: string;
  readonly belongMonth: string;
  readonly monthReturnCount: number;
  readonly isOverLimit: number;
}

export interface ReturnListQuery {
  readonly customerId?: number;
  readonly salesId?: number;
  readonly belongMonth?: string;
}

export function listReturns(query: ReturnListQuery = {}): Promise<readonly ReturnRecord[]> {
  return apiGet<readonly ReturnRecord[]>('/returns', { ...query });
}
