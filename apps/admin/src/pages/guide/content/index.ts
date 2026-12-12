/**
 * 操作指南内容源聚合入口（CH-31 用户手册版）。
 *
 * 内容取自 docs/操作指南_用户手册.md：6 章（通用 / 业务员 / 主管 / 管理员 / 手机 APP / 常见问题），
 * 面向一线使用者，只讲场景与操作，不含接口、错误码、路由等技术信息。
 * 旧的 14 章技术文档式内容源（common/customer-pool/comms-tags/performance/template-log）
 * 已停止引用，文件保留仅供历史追溯。
 */

import type { GuideChapter, GuideDocument } from '../types.ts';
import { manualChapters } from './manual.ts';

/** 全部 6 章，按章节 id 升序（g0 → g5）渲染。 */
export const GUIDE_CHAPTERS: readonly GuideChapter[] = [...manualChapters].sort((a, b) =>
  a.id.localeCompare(b.id),
);

/** 内容版本与更新日期（页脚展示用）。 */
export const GUIDE_CONTENT_VERSION = '2.0.0';

export const GUIDE_DOCUMENT: GuideDocument = {
  contentVersion: GUIDE_CONTENT_VERSION,
  updatedAt: '2026-12-11',
  chapters: GUIDE_CHAPTERS,
};
