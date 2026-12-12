/**
 * B2 公共池 REST 封装（GET /pool）。
 * TODO: PoolItem 目前只在后端 pool.service.ts，待进入 shared 后改 import type。
 */

import { apiGet } from './client';
import type { Paginated } from '@keimai/shared';

export interface PoolItem {
  readonly id: number;
  readonly name: string;
  readonly phoneMask: string;
  readonly poolStatus: string;
  readonly poolReturnSeq: number;
  readonly latestSystemTagContent: string | null;
  readonly latestSystemTagAt: string | null;
  readonly returned: boolean;
}

export function listPoolItems(limit = 200): Promise<readonly PoolItem[]> {
  return apiGet<readonly PoolItem[]>('/pool', { limit });
}

/** CH-25 服务端分页（兼容式：带 page 参数后端返回 Paginated）。 */
export function listPoolItemsPaged(page: number, pageSize = 20): Promise<Paginated<PoolItem>> {
  return apiGet<Paginated<PoolItem>>('/pool', { page, pageSize });
}