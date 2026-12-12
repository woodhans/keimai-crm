/**
 * B2 跟进 REST 封装。
 * TODO: CreateFollowUpInput / UpdateFollowUpInput / FollowUpItem 目前只在后端
 * follow-up.dto.ts / entity.ts，待进入 shared 后改 import type。
 */

import type { Intention } from '@keimai/shared';
import type { TagAttachment } from './tag';
import { apiGet, apiPost, apiPut } from './client';
import type { Paginated } from '@keimai/shared';

export interface CreateFollowUpInput {
  readonly customerId: number;
  readonly callSessionId: number;
  readonly summary: string;
  readonly intention: Intention;
  readonly nextFollowAt?: string | null;
  readonly tags: readonly TagAttachment[];
  readonly isSupplemented?: boolean;
}

export interface UpdateFollowUpInput {
  readonly summary?: string;
  readonly intention?: Intention;
  readonly nextFollowAt?: string | null;
}

export interface FollowUpItem {
  readonly id: number;
  readonly customerId: number;
  readonly callSessionId: number;
  readonly salesId: number;
  readonly summary: string;
  readonly intention: Intention;
  readonly nextFollowAt: string | null;
  readonly bizTagCount: number;
  readonly isSupplemented: number;
  readonly createdAt: string;
}

export function createFollowUp(body: CreateFollowUpInput): Promise<FollowUpItem> {
  return apiPost<FollowUpItem>('/follow-ups', body);
}

export function updateFollowUp(id: number, body: UpdateFollowUpInput): Promise<FollowUpItem> {
  return apiPut<FollowUpItem>(`/follow-ups/${id}`, body);
}

export function listFollowUps(
  filter: { customerId?: number; salesId?: number } = {},
): Promise<readonly FollowUpItem[]> {
  return apiGet<readonly FollowUpItem[]>('/follow-ups', { ...filter });
}

/** CH-25 服务端分页。 */
export function listFollowUpsPaged(
  filter: { customerId?: number; salesId?: number },
  page: number,
  pageSize = 20,
): Promise<Paginated<FollowUpItem>> {
  return apiGet<Paginated<FollowUpItem>>('/follow-ups', { ...filter, page, pageSize });
}