/**
 * B2 标签 REST 封装。系统标签只读区：本文件**不提供**任何系统标签写函数，
 * 与后端 42204 SYSTEM_TAG_IMMUTABLE 对齐。
 * TODO: 下列 interface 目前只在后端 tag.dto.ts / entity.ts，待进入 shared 后改 import type。
 */

import type { ValueType } from '@keimai/shared';
import { apiDelete, apiGet, apiPost, apiPostVoid, apiPut } from './client';
import type { Paginated } from '@keimai/shared';

export interface TagDictionaryItem {
  readonly id: number;
  readonly tagName: string;
  readonly category: string | null;
  readonly valueType: ValueType;
  readonly valueRequired: number;
  readonly enabled: number;
  readonly isDeleted: number;
  readonly useCount: number;
}

export interface CreateDictionaryInput {
  readonly tagName: string;
  readonly category?: string;
  readonly valueType?: ValueType;
  readonly valueRequired?: number;
}

export interface UpdateDictionaryInput {
  readonly tagName?: string;
  readonly enabled?: number;
}

export interface SystemTagItem {
  readonly id: number;
  readonly customerId: number;
  readonly tagCode: string;
  readonly content: string;
  readonly reasonCode: string | null;
  readonly createdAt: string;
}

export interface BizTagItem {
  readonly id: number;
  readonly customerId: number;
  readonly tagId: number;
  readonly tagValue: string | null;
  readonly status: string;
  readonly createdAt: string;
}

export interface CustomerTagsView {
  readonly system: readonly SystemTagItem[];
  readonly biz: readonly BizTagItem[];
}

export interface TagAttachment {
  readonly tagId: number;
  readonly value?: string | null;
}

export function listDictionary(): Promise<readonly TagDictionaryItem[]> {
  return apiGet<readonly TagDictionaryItem[]>('/tags/dictionary');
}

/** 只读：系统标签视图，调用方不得提供任何编辑/删除入口。 */
export function listSystemTags(customerId: number): Promise<readonly SystemTagItem[]> {
  return apiGet<readonly SystemTagItem[]>('/tags/system', { customerId });
}

export function createDictionary(body: CreateDictionaryInput): Promise<TagDictionaryItem> {
  return apiPost<TagDictionaryItem>('/tags/dictionary', body);
}

export function updateDictionary(
  id: number,
  body: UpdateDictionaryInput,
): Promise<TagDictionaryItem> {
  return apiPut<TagDictionaryItem>(`/tags/dictionary/${id}`, body);
}

export function deleteDictionary(id: number, reason = '后台删除'): Promise<void> {
  return apiDelete(`/tags/dictionary/${id}`, { reason });
}

export function listCustomerTags(customerId: number): Promise<CustomerTagsView> {
  return apiGet<CustomerTagsView>(`/customers/${customerId}/tags`);
}

/** 打业务标签：1~5 个；带值标签的 value 必填（后端强校验）。 */
export function attachBizTags(
  customerId: number,
  tags: readonly TagAttachment[],
): Promise<readonly BizTagItem[]> {
  return apiPost<readonly BizTagItem[]>(`/customers/${customerId}/tags`, { tags });
}

export function removeBizTag(
  customerId: number,
  tagInstanceId: number,
  reason?: string,
): Promise<void> {
  return apiPostVoid(`/customers/${customerId}/tags/remove`, {
    tagInstanceId,
    ...(reason !== undefined ? { reason } : {}),
  });
}

/** CH-25 服务端分页（标签字典主表）。 */
export function listDictionaryPaged(page: number, pageSize = 20): Promise<Paginated<TagDictionaryItem>> {
  return apiGet<Paginated<TagDictionaryItem>>('/tags/dictionary', { page, pageSize });
}