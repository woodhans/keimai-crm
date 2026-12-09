/**
 * 指南内容源 · 模板库 / 我的模板 / 离职代管 / 操作日志
 *
 * 文案逐字转写自 PRD（KM-PRD-2026-003 / CH-14 V2.3）§12.4.2 / §12.4.3 / §12.15 附录 E，
 * 未作润色或改写。roles 为字面量数组（ROLE.ADMIN 等），供静态校验脚本解析。
 *
 * relatedPages 为**章节级**（PRD §12.6.2 内容模型）：= 本章各小节关联页的并集，
 * 可达性按**章节 roles** 判定（PM 裁决），不做块级页面映射。
 */

import { ROLE } from '@keimai/shared';

import type { GuideChapter } from '../types.ts';

/** g9 公共模板库 */
const G9_CHAPTER: GuideChapter = {
  id: 'g9',
  title: '公共模板库',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/templates',
        '对应接口：GET /templates、GET /templates/defaults、GET /templates/visible、GET /templates/resolve、POST /templates、PUT/DELETE /templates/:id、GET /templates/:id/change-logs、POST /templates/:id/attachments、GET /templates/:id/attachments/:attachmentId/url、POST /templates/:id/disable、enable、archive、set-default、force-offline',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g9-s1',
      items: ['进 `/templates`', '看三类模板 / 域 / 状态 / 移交状态', '点「变更历史」看前后快照'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g9-s1',
      items: ['每类恰 1 条系统默认兜底', '变更历史含操作人与角色'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g9-s2',
      items: [
        '「新建模板」/「编辑」',
        '填标题/类型(`VERIFY`/`INTRO`/`INTENT`)/域/正文',
        '「启用/停用/归档」',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g9-s2',
      items: ['A/S **对等写**', '「设默认」「强制下线」**仅 ADMIN**'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g9-s3',
      items: ['选中模板', '「附件」上传', '「获取签名 URL」打开'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g9-s3',
      items: [
        '扩展名白名单（`42209`）、magic number（`42210`）、大小（`42211`）',
        '**公共模板不能删除**（`40921`）（E1）',
      ],
    },
  ],
  relatedPages: ['/templates'],
  relatedApis: [
    '/templates',
    '/templates/defaults',
    '/templates/visible',
    '/templates/resolve',
    '/templates/admin-custody',
  ],
  updatedAt: '2026-12-08',
};

/** g10 我的模板（私有） */
const G10_CHAPTER: GuideChapter = {
  id: 'g10',
  title: '我的模板（私有）',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/templates/my',
        '对应接口：GET /templates、POST /templates、PUT/DELETE /templates/:id（scope=PRIVATE）',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g10-s1',
      items: ['进 `/templates/my`', '「新建私有模板」', '「编辑」/「删除」'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g10-s1',
      items: [
        '只显示 `scope=PRIVATE` 且归属本人',
        '私有可逻辑删除，公共/系统默认不可删（`40921`/`40922`）',
      ],
    },
  ],
  relatedPages: ['/templates/my'],
  relatedApis: ['/templates'],
  updatedAt: '2026-12-08',
};

/** g11 离职代管处置 */
const G11_CHAPTER: GuideChapter = {
  id: 'g11',
  title: '离职代管处置',
  roles: [ROLE.ADMIN],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN],
      items: [
        '对应页面：/templates/custody',
        '对应接口：GET /templates/admin-custody、POST /templates/:id/assign、POST /templates/:id/publish',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN],
      sectionId: 'g11-s1',
      items: [
        '进 `/templates/custody`',
        '选处置（公开 PUBLIC / 指派 SALES / 指派 SUPERVISOR）',
        '填确认令牌 + 变更原因（指派另填接收人 ID）',
        '提交',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN],
      sectionId: 'g11-s1',
      items: [
        '三处置**均需二次确认**（`42213`）',
        '公开后 `is_system_default` 恒为 0',
        '指派仍归接收人私有域',
      ],
    },
  ],
  relatedPages: ['/templates/custody'],
  relatedApis: ['/templates/admin-custody'],
  updatedAt: '2026-12-08',
};

/** g12 操作日志与审计 */
const G12_CHAPTER: GuideChapter = {
  id: 'g12',
  title: '操作日志与审计',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      items: ['对应页面：/logs', '对应接口：GET /logs'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g12-s1',
      items: ['进 `/logs`', '按 action/target/操作人/起止日期筛选', '看明细 JSON 与 IP'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g12-s1',
      items: ['只读', 'ADMIN 全量 / SUP 所辖', '`limit` ≤ 200', 'SALES 无入口（`40302`）'],
    },
  ],
  relatedPages: ['/logs'],
  relatedApis: ['/logs'],
  updatedAt: '2026-12-08',
};

export const templateLogChapters: readonly GuideChapter[] = [
  G9_CHAPTER,
  G10_CHAPTER,
  G11_CHAPTER,
  G12_CHAPTER,
];
