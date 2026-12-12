/**
 * 操作指南（/guide）内容模型类型。
 *
 * ★ 契约来源：`docs/system_design.md` §12.6.3（现行契约）。
 *   该节之前存在两套冲突草案（§5.1 的 paragraphs/steps/cautions + GuideStep/GuideCaution），
 *   已标注「已作废」—— **本文件是唯一现行契约**，内容源与渲染层都以此为准。
 *
 * ★ 块级 `roles` 只用于「块内文案对谁可见」，**不用于关联页可达性判定**
 *   （关联页按**章节级** `relatedPages` + 章节 `roles` 判定，见 model.ts 的 selectLinks）。
 *
 * ★ `relatedPages` / `relatedApis` 均为**章节级**：relatedPages 只能取 ROUTE_META 的
 *   12 个既有 path；relatedApis 只写静态路径（不写 :id）。
 */

import type { Role } from '@keimai/shared';

/** 块类型：是什么 / 怎么做 / 注意什么 / 常见问题问答。 */
export type GuideBlockKind = 'what' | 'how' | 'caution' | 'faq';

/**
 * 一个内容块。
 *
 * - `kind`：块的三段类别。同章内**可出现多个同 kind 的块**（按 roles 拆角色差异），
 *   渲染必须按 kind 分组遍历，不能按「每 kind 各取一个」。
 * - `sectionId`：小节 id（`gN-sM`），`how` 与 `caution` 成对共用同一个；
 *   `what` 为章级块，无 sectionId。
 */
export interface GuideBlock {
  readonly kind: GuideBlockKind;
  readonly roles: readonly Role[];
  readonly items: readonly string[];
  readonly sectionId?: string;
}

/** 一个章节（1 章 = 1 个真实页面 / 功能域）。 */
export interface GuideChapter {
  /** 章节 id，g0 ~ g13。 */
  readonly id: string;
  readonly title: string;
  /** 章节归属角色（**精确匹配**，不做超集推导）。 */
  readonly roles: readonly Role[];
  readonly blocks: readonly GuideBlock[];
  /** 章节级关联页面（∈ ROUTE_META 的 12 个 path；可为 []）。 */
  readonly relatedPages: readonly string[];
  /** 章节级关联接口（静态路径，章节级即可）。 */
  readonly relatedApis: readonly string[];
  readonly updatedAt: string;
}

/** 整份指南文档（页脚展示内容版本与更新日期用）。 */
export interface GuideDocument {
  readonly contentVersion: string;
  readonly updatedAt: string;
  readonly chapters: readonly GuideChapter[];
}
