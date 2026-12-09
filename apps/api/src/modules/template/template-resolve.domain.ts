/**
 * 模板取值域：R-55 五档优先级 + 两层可见。
 * 私有仅 owner_id=:me，**不穿透所辖**；公共全员可见且全局单一库（无部门维度）。
 * 纯函数，便于单测私有隔离。
 */

import {
  SELECTION_REASON,
  TEMPLATE_SCOPE,
  TEMPLATE_STATUS,
  type ResolveResultDto,
  type SelectionReason,
  type TemplateScope,
} from '@keimai/shared';

export interface ResolvableTemplate {
  readonly id: number;
  readonly type: string;
  readonly title: string;
  readonly content: string;
  readonly scope: TemplateScope;
  readonly ownerId: number | null;
  readonly isSystemDefault: boolean | number;
  readonly status: string;
}

/** 可见性判定：PUBLIC 全员；PRIVATE 必须 ownerId === actorId（SUPERVISOR 也不穿透）。 */
export function isVisible(template: ResolvableTemplate, actorId: number): boolean {
  if (template.status === TEMPLATE_STATUS.DELETED) return false;
  if (template.scope === TEMPLATE_SCOPE.PUBLIC) return true;
  return template.ownerId === actorId;
}

/** 按 id 精确定位，先过可见性；拒绝时不泄露标题/正文（返回 null）。 */
export function findVisibleById(
  templates: readonly ResolvableTemplate[],
  id: number,
  actorId: number,
): ResolvableTemplate | null {
  const row = templates.find((item) => item.id === id);
  return row !== undefined && isVisible(row, actorId) ? row : null;
}

/** 五档优先级：手动指定 > 本人私有默认 > 公共默认 > 系统兜底 > 无匹配。 */
export function resolveByPriority(
  templates: readonly ResolvableTemplate[],
  input: {
    readonly type: string;
    readonly actorId: number;
    readonly manualTemplateId?: number | null;
  },
): { template: ResolvableTemplate | null; reason: SelectionReason } {
  const visible = templates.filter(
    (item) => item.type === input.type && isVisible(item, input.actorId),
  );

  if (input.manualTemplateId !== undefined && input.manualTemplateId !== null) {
    const manual = visible.find((item) => item.id === input.manualTemplateId);
    if (manual !== undefined) {
      return { template: manual, reason: SELECTION_REASON.MANUAL_SESSION_ONLY };
    }
  }
  const privateDefault = visible.find(
    (item) => item.scope === TEMPLATE_SCOPE.PRIVATE && item.ownerId === input.actorId,
  );
  if (privateDefault !== undefined) {
    return { template: privateDefault, reason: SELECTION_REASON.PRIVATE_DEFAULT };
  }
  const publicDefault = visible.find(
    (item) => item.scope === TEMPLATE_SCOPE.PUBLIC && !item.isSystemDefault,
  );
  if (publicDefault !== undefined) {
    return { template: publicDefault, reason: SELECTION_REASON.PUBLIC_DEFAULT };
  }
  const fallback = visible.find((item) => Boolean(item.isSystemDefault));
  if (fallback !== undefined) {
    return { template: fallback, reason: SELECTION_REASON.SYSTEM_DEFAULT_FALLBACK };
  }
  return { template: null, reason: SELECTION_REASON.NO_MATCH };
}

/** 拒绝响应统一形态：不携带标题/文件名/正文，避免越权探测。 */
export function denyResult(): ResolveResultDto {
  return {
    templateId: null,
    selectionReason: SELECTION_REASON.NO_MATCH,
    originalContent: '',
    resolvedText: '',
    variablesApplied: [],
    warnings: [],
    attachmentManifest: [],
  };
}
