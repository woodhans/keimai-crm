/** 模板 DTO：复用 shared 验证 Schema，本文件只加传输层细分类型。 */

import type {
  CreateTemplateRequest,
  UpdateTemplateRequest,
  AssignTemplateRequest,
  PublishTemplateRequest,
} from '@keimai/shared';

export type {
  CreateTemplateRequest,
  UpdateTemplateRequest,
  AssignTemplateRequest,
  PublishTemplateRequest,
};

export interface ResolveQuery {
  readonly type: 'VERIFY' | 'INTRO' | 'INTENT';
  readonly manualTemplateId?: number;
  readonly customerName?: string;
  readonly salesName?: string;
  readonly company?: string;
  readonly product?: string;
}

export interface ActionRequest {
  readonly reason?: string;
  readonly type?: 'VERIFY' | 'INTRO' | 'INTENT';
}

export interface CustodyDisposeRequest extends AssignTemplateRequest {
  readonly disposition: 'PUBLISH' | 'ASSIGN_SALES' | 'ASSIGN_SUPERVISOR';
}

export interface AttachmentUpload {
  readonly fileName: string;
  readonly buffer: Buffer;
}
