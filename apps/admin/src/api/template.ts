/**
 * B6 模板 REST 封装。写操作请求契约复用 shared 的 zod 推导类型（单一来源）。
 * TODO: TemplateItem / ChangeLogItem 目前只在后端 entity.ts，待进入 shared 后改 import type。
 */

import type {
  AssignTemplateRequest,
  CreateTemplateRequest,
  PublishTemplateRequest,
  TemplateAttachmentVO,
  UpdateTemplateRequest,
} from '@keimai/shared';
import type { TemplateType } from '@keimai/shared';
import { apiDelete, apiGet, apiGetNullable, apiPost, apiPut } from './client';
import type { Paginated } from '@keimai/shared';

export interface TemplateItem {
  readonly id: number;
  readonly type: TemplateType;
  readonly content: string;
  readonly title: string;
  readonly scope: string;
  readonly partitionKey: string;
  readonly ownerId: number | null;
  readonly status: string;
  readonly isSystemDefault: number;
  readonly version: number;
  readonly transferStatus: string;
  readonly updatedBy: number;
  readonly updatedAt: string;
}

export interface ChangeLogItem {
  readonly id: number;
  readonly templateId: number;
  readonly action: string;
  readonly beforeSnapshot: Record<string, unknown> | null;
  readonly afterSnapshot: Record<string, unknown>;
  readonly diff: Record<string, unknown> | null;
  readonly operatorId: number;
  readonly operatorRole: string;
  readonly changeReason: string | null;
  readonly createdAt: string;
}

export interface TemplateActionBody {
  readonly reason?: string;
}

export function listTemplates(): Promise<readonly TemplateItem[]> {
  return apiGet<readonly TemplateItem[]>('/templates');
}

export function listDefaults(type?: TemplateType): Promise<readonly TemplateItem[]> {
  return apiGet<readonly TemplateItem[]>('/templates/defaults', { type });
}

export function listVisible(): Promise<readonly TemplateItem[]> {
  return apiGet<readonly TemplateItem[]>('/templates/visible');
}

export function getTemplate(id: number): Promise<TemplateItem> {
  return apiGet<TemplateItem>(`/templates/${id}`);
}

export function createTemplate(body: CreateTemplateRequest): Promise<TemplateItem> {
  return apiPost<TemplateItem>('/templates', body);
}

export function updateTemplate(id: number, body: UpdateTemplateRequest): Promise<TemplateItem> {
  return apiPut<TemplateItem>(`/templates/${id}`, body);
}

export function deleteTemplate(id: number): Promise<void> {
  return apiDelete(`/templates/${id}`);
}

export function listChangeLogs(id: number): Promise<readonly ChangeLogItem[]> {
  return apiGet<readonly ChangeLogItem[]>(`/templates/${id}/change-logs`);
}

export function addAttachment(
  id: number,
  fileName: string,
  base64: string,
): Promise<TemplateAttachmentVO> {
  return apiPost<TemplateAttachmentVO>(`/templates/${id}/attachments`, { fileName, base64 });
}

/** 只拿签名 URL，不下发 object_key / bucket。 */
export function getAttachmentUrl(
  id: number,
  attachmentId: number,
): Promise<{ url: string } | null> {
  return apiGetNullable<{ url: string }>(`/templates/${id}/attachments/${attachmentId}/url`);
}

export function templateAction(
  id: number,
  action: string,
  body: TemplateActionBody = {},
): Promise<TemplateItem> {
  return apiPost<TemplateItem>(`/templates/${id}/${action}`, body);
}

export function assignTemplate(id: number, body: AssignTemplateRequest): Promise<TemplateItem> {
  return apiPost<TemplateItem>(`/templates/${id}/assign`, body);
}

export function publishTemplate(id: number, body: PublishTemplateRequest): Promise<TemplateItem> {
  return apiPost<TemplateItem>(`/templates/${id}/publish`, body);
}

/** 离职代管清单（ADMIN 独享）。 */
export function listAdminCustody(): Promise<readonly TemplateItem[]> {
  return apiGet<readonly TemplateItem[]>('/templates/admin-custody');
}

/** CH-25 服务端分页（模板库主表）。 */
export function listTemplatesPaged(
  page: number,
  pageSize = 20,
  scope?: string,
): Promise<Paginated<TemplateItem>> {
  return apiGet<Paginated<TemplateItem>>('/templates', {
    page,
    pageSize,
    ...(scope !== undefined ? { scope } : {}),
  });
}

/** CH-25 服务端分页（离职代管）。 */
export function listAdminCustodyPaged(page: number, pageSize = 20): Promise<Paginated<TemplateItem>> {
  return apiGet<Paginated<TemplateItem>>('/templates/admin-custody', { page, pageSize });
}