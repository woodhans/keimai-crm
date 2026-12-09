/**
 * 指南内容源 · 绩效规则 / 结算单与绩效结果
 *
 * 文案逐字转写自 PRD（KM-PRD-2026-003 / CH-14 V2.3）§12.4.2 / §12.4.3 / §12.15 附录 E，
 * 未作润色或改写。roles 为字面量数组（ROLE.ADMIN 等），供静态校验脚本解析。
 *
 * relatedPages 为**章节级**（PRD §12.6.2 内容模型）：= 本章各小节关联页的并集，
 * 可达性按**章节 roles** 判定（PM 裁决），不做块级页面映射。
 */

import { ROLE } from '@keimai/shared';

import type { GuideChapter } from '../types.ts';

/** g7 绩效规则 */
const G7_CHAPTER: GuideChapter = {
  id: 'g7',
  title: '绩效规则',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/performance/rules',
        '对应接口：GET /performance/rules、PUT /performance/rules、POST /performance/rules/immediate-recalc',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN],
      sectionId: 'g7-s1',
      items: [
        '进 `/performance/rules`',
        '「新增/更新规则」',
        '填月份/作用域/薪资/日目标/月目标/变更原因',
        '可选「立即重算」',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN],
      sectionId: 'g7-s1',
      items: [
        '`valid_seconds` 服务端固化、**客户端不展示不提交**（`42208`）',
        '月中改次月生效',
        '`DEPT` 未启用（`42212`）',
      ],
    },
  ],
  relatedPages: ['/performance/rules'],
  relatedApis: ['/performance/rules', '/performance/rules/immediate-recalc'],
  updatedAt: '2026-12-08',
};

/** g8 结算单与绩效结果 */
const G8_CHAPTER: GuideChapter = {
  id: 'g8',
  title: '结算单与绩效结果',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/performance/results',
        '对应接口：GET /performance/results、GET /performance/my、POST /performance/results/:id/confirm、.../pay、.../new-version',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN],
      sectionId: 'g8-s1',
      items: [
        '进 `/performance/results`',
        '展开行看规则快照与重算明细',
        '「确认」',
        '「支付」填凭证号',
        '「新版本」填变更原因',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN],
      sectionId: 'g8-s1',
      items: [
        '确认/支付/新版本**仅 ADMIN**，非 ADMIN 提交 `40301`',
        '状态 `DRAFT→CONFIRMED→PAID` 不可逆（`40915`）',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g8-s2',
      items: ['进 `/performance/results`', '看本人 / 所辖的完成率与应付金额'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g8-s2',
      items: ['SALES 列表接口强制收敛为本人（传他人 `salesId` 返回 `40302`）'],
    },
  ],
  relatedPages: ['/performance/results'],
  relatedApis: ['/performance/results', '/performance/my'],
  updatedAt: '2026-12-08',
};

export const performanceChapters: readonly GuideChapter[] = [G7_CHAPTER, G8_CHAPTER];
