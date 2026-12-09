/**
 * 指南内容源聚合入口。
 *
 * 14 章按 g0..g13 顺序聚合，供页面与静态校验脚本消费。
 * 文案逐字转写自 PRD §12.15 附录 E（26 个小节），未作润色或改写。
 */

import type { GuideChapter, GuideDocument } from '../types.ts';

import { commonChapters } from './common.ts';
import { customerPoolChapters } from './customer-pool.ts';
import { commsTagsChapters } from './comms-tags.ts';
import { performanceChapters } from './performance.ts';
import { templateLogChapters } from './template-log.ts';

/**
 * 章节号 → 渲染序号（`g0`~`g13` ⇒ 0..13）。
 *
 * 目录（Anchor）与右侧卡片均按此序渲染，故**渲染顺序由 id 决定，与文件分组无关**
 * —— 文件按主题拆分（common / customer-pool / …），`g13`（常见问题）寄居 common.ts，
 * 若直接按文件顺序拼装，FAQ 章会插到 `g1` 与 `g2` 之间（PRD §12.5.2 要求 `g13` 在末位）。
 */
function chapterSeq(id: string): number {
  const n = Number(id.replace(/^g/, ''));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

/** 全部 14 章，按章节 id 升序（g0 → g13）。 */
export const GUIDE_CHAPTERS: readonly GuideChapter[] = [
  ...commonChapters,
  ...customerPoolChapters,
  ...commsTagsChapters,
  ...performanceChapters,
  ...templateLogChapters,
].sort((a, b) => chapterSeq(a.id) - chapterSeq(b.id));

/** 内容版本与更新日期（页脚展示用）。 */
export const GUIDE_CONTENT_VERSION = '1.0.0';

export const GUIDE_DOCUMENT: GuideDocument = {
  contentVersion: GUIDE_CONTENT_VERSION,
  updatedAt: '2026-12-08',
  chapters: GUIDE_CHAPTERS,
};
