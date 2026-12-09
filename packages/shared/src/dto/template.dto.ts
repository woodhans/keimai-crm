/**
 * 话术模板 DTO（CH-13 / R-D）。
 * 所有读写按 id 定位；type 仅为分类维度；四类变量见 constants/variables.constant.ts。
 * 移交 / 指派 / 公开均需二次确认 confirmToken + changeReason，且不删除模板与附件。
 */

import { z } from 'zod';
import { ROLE } from '../enums/role.enum';
import {
  TEMPLATE_TYPE,
  TEMPLATE_SCOPE,
  TEMPLATE_PARTITION,
  TEMPLATE_STATUS,
} from '../enums/template.enum';

const typeValues = [TEMPLATE_TYPE.VERIFY, TEMPLATE_TYPE.INTRO, TEMPLATE_TYPE.INTENT] as const;
const scopeValues = [TEMPLATE_SCOPE.PUBLIC, TEMPLATE_SCOPE.PRIVATE] as const;
const partitionValues = [TEMPLATE_PARTITION.GLOBAL, TEMPLATE_PARTITION.DEPT] as const;

export const createTemplateSchema = z.object({
  title: z.string().min(1).max(128),
  type: z.enum(typeValues),
  scope: z.enum(scopeValues).default(TEMPLATE_SCOPE.PRIVATE),
  partitionKey: z.enum(partitionValues).default(TEMPLATE_PARTITION.GLOBAL),
  content: z.string().min(1),
  relationReasonCode: z.string().max(32).nullable().default(null),
  relationTagIds: z.array(z.number().int().positive()).max(64).nullable().default(null),
  clientRequestId: z.string().min(1).max(64),
});

export type CreateTemplateRequest = z.infer<typeof createTemplateSchema>;

export const updateTemplateSchema = createTemplateSchema.partial().extend({
  id: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  changeReason: z.string().max(512).nullable().default(null),
  confirmToken: z.string().max(128).nullable().default(null),
});

export type UpdateTemplateRequest = z.infer<typeof updateTemplateSchema>;

/** R-D：指派给 SALES 或 SUPERVISOR，SUPERVISOR 接收仍归个人私有域。 */
export const assignTemplateSchema = z.object({
  assigneeId: z.number().int().positive(),
  assigneeRole: z.enum([ROLE.SALES, ROLE.SUPERVISOR] as const),
  confirmToken: z.string().min(1).max(128),
  changeReason: z.string().min(1).max(512),
});

export type AssignTemplateRequest = z.infer<typeof assignTemplateSchema>;

/** R-D：公开为 PUBLIC + GLOBAL，is_system_default 恒为 0。 */
export const publishTemplateSchema = z.object({
  confirmToken: z.string().min(1).max(128),
  changeReason: z.string().min(1).max(512),
});

export type PublishTemplateRequest = z.infer<typeof publishTemplateSchema>;

export interface TemplateAttachmentVO {
  readonly id: number;
  readonly fileName: string;
  readonly fileExt: string;
  readonly fileSize: number;
  readonly category: string;
  readonly magicNumberVerified: boolean;
}

export interface VisibleTemplateVO {
  readonly id: number;
  readonly title: string;
  readonly type: string;
  readonly scope: string;
  readonly partitionKey: string;
  readonly status: string;
  readonly isSystemDefault: boolean;
  readonly sourceBadge: 'PUBLIC' | 'MINE';
  readonly version: number;
  readonly attachments: readonly TemplateAttachmentVO[];
}

export interface ResolveResultDto {
  readonly templateId: number | null;
  readonly selectionReason: string;
  readonly originalContent: string;
  readonly resolvedText: string;
  readonly variablesApplied: readonly string[];
  readonly warnings: readonly { code: string; variable: string; blocking: false }[];
  readonly attachmentManifest: readonly { fileName: string; fileExt: string; fileSize: number }[];
}

/** 模板状态流转的合法目标集合（服务端二次校验用）。 */
export const ALLOWED_TEMPLATE_STATUS_VALUES: readonly string[] = [
  TEMPLATE_STATUS.DRAFT,
  TEMPLATE_STATUS.ENABLED,
  TEMPLATE_STATUS.DISABLED,
  TEMPLATE_STATUS.ARCHIVED,
  TEMPLATE_STATUS.DELETED,
] as const;
