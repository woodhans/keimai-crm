/**
 * 指南内容源 · 标签 / 沟通记录与跟进登记
 *
 * 文案逐字转写自 PRD（KM-PRD-2026-003 / CH-14 V2.3）§12.4.2 / §12.4.3 / §12.15 附录 E，
 * 未作润色或改写。roles 为字面量数组（ROLE.ADMIN 等），供静态校验脚本解析。
 *
 * relatedPages 为**章节级**（PRD §12.6.2 内容模型）：= 本章各小节关联页的并集，
 * 可达性按**章节 roles** 判定（PM 裁决），不做块级页面映射。
 */

import { ROLE } from '@keimai/shared';

import type { GuideChapter } from '../types.ts';

/** g5 标签与系统标签 */
const G5_CHAPTER: GuideChapter = {
  id: 'g5',
  title: '标签与系统标签',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/tags',
        '对应接口：GET /tags/dictionary、POST/PUT/DELETE /tags/dictionary、GET /tags/system、GET/POST /customers/:id/tags、POST /customers/:id/tags/remove',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g5-s1',
      items: ['进 `/tags`', '填客户 ID', '选 1~5 个业务标签（`TEXT` 类型需填值）', '点「打标签」'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g5-s1',
      items: ['业务标签 1~5 个、超出返回 `42205`'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN],
      sectionId: 'g5-s2',
      items: ['「标签字典」卡片', '「新建标签」', '「编辑」/「删除」'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN],
      sectionId: 'g5-s2',
      items: ['字典 CRUD **仅 ADMIN**', '删除留痕'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g5-s3',
      items: ['「系统标签（只读）」卡片填客户 ID', '看标签码/内容/原因码'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g5-s3',
      items: ['系统标签**任何角色不可编辑删除**（`42204`）'],
    },
  ],
  relatedPages: ['/tags'],
  relatedApis: ['/tags/dictionary', '/tags/system'],
  updatedAt: '2026-12-08',
};

/** g6 沟通记录与跟进登记 */
const G6_CHAPTER: GuideChapter = {
  id: 'g6',
  title: '沟通记录与跟进登记',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/communications',
        '对应接口：GET /follow-ups、POST /follow-ups、PUT /follow-ups/:id',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g6-s1',
      items: [
        '进 `/communications`',
        '「跟进」页签',
        '「登记跟进」',
        '填客户 ID / 会话 ID / 小结（≥10 字）/ 意向 / 1~5 个标签',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g6-s1',
      items: ['校验失败 `42206`', '同一会话重复登记 `40916`', '**通话页签当前是占位**'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g6-s2',
      items: ['「待补录」页签', '「补录跟进」', '补齐小结与标签'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g6-s2',
      items: ['待补录 = `is_supplemented=0`', '补录**不改**通话判定与绩效'],
    },
  ],
  relatedPages: ['/communications'],
  relatedApis: ['/follow-ups'],
  updatedAt: '2026-12-08',
};

export const commsTagsChapters: readonly GuideChapter[] = [G5_CHAPTER, G6_CHAPTER];
