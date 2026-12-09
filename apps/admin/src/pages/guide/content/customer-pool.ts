/**
 * 指南内容源 · 客户资料 / 公共池 / 任务分配与回收
 *
 * 文案逐字转写自 PRD（KM-PRD-2026-003 / CH-14 V2.3）§12.4.2 / §12.4.3 / §12.15 附录 E，
 * 未作润色或改写。roles 为字面量数组（ROLE.ADMIN 等），供静态校验脚本解析。
 *
 * relatedPages 为**章节级**（PRD §12.6.2 内容模型）：= 本章各小节关联页的并集，
 * 可达性按**章节 roles** 判定（PM 裁决），不做块级页面映射。
 */

import { ROLE } from '@keimai/shared';

import type { GuideChapter } from '../types.ts';

/** g2 客户资料：导入、列表、详情与轨迹 */
const G2_CHAPTER: GuideChapter = {
  id: 'g2',
  title: '客户资料：导入、列表、详情与轨迹',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/customers',
        '对应接口：GET /customers、GET /customers/:id、GET /customers/:id/trajectory、POST /customers/import、POST /customers/:id/claim、POST /customers/:id/assign、POST /customers/:id/recycle',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g2-s1',
      items: [
        '进 `/customers`',
        '点「导入 Excel」',
        '选 `.xlsx/.xls`',
        '看结果提示「新建 N / 重复跳过 M / 失败 K」',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g2-s1',
      items: [
        '手机号唯一查重（`40903`）',
        '**SALES 也看得到此按钮但提交 403**（E2）',
        '导入是**全量或失败行**，非部分成功',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g2-s2',
      items: ['在列表点「详情」', '看脱敏资料', '点「轨迹」看历史动作'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g2-s2',
      items: ['列表手机号始终脱敏', '轨迹含动作 / 操作人 / 时间'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g2-s3',
      items: ['点「分配」', '填业务员 ID（+可选原因）', '提交', '点「回收」回公共池'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g2-s3',
      items: ['分配/回收需 `version` 乐观锁，冲突返回 `40910`', '主管代操作**留痕**'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN],
      sectionId: 'g2-s4',
      items: ['客户详情抽屉', '切「明文手机号（仅 ADMIN）」页签', '复制'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN],
      sectionId: 'g2-s4',
      items: ['**查看会写操作日志**', '主管/业务员**无此页签**'],
    },
  ],
  relatedPages: ['/customers'],
  relatedApis: ['/customers', '/customers/import', '/customers/pool'],
  updatedAt: '2026-12-08',
};

/** g3 公共池与抢领 */
const G3_CHAPTER: GuideChapter = {
  id: 'g3',
  title: '公共池与抢领',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/pool',
        '对应接口：GET /pool、GET /customers/pool、POST /customers/:id/claim',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g3-s1',
      items: ['进 `/pool`', '看排序（最近系统标签置顶 → 回流序号倒序）', '点「轨迹」'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g3-s1',
      items: ['列表只读脱敏号', '系统标签是回流原因说明，不可编辑'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g3-s2',
      items: ['点「抢领」', '冲突看提示'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g3-s2',
      items: [
        '先到先得，冲突 `40910`',
        '**自己回收的客户 24h 内不能再抢**（`40911`）',
        '接口对所有登录角色开放（E3）',
      ],
    },
  ],
  relatedPages: ['/pool'],
  relatedApis: ['/pool'],
  updatedAt: '2026-12-08',
};

/** g4 任务分配与回收 */
const G4_CHAPTER: GuideChapter = {
  id: 'g4',
  title: '任务分配与回收',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      items: [
        '对应页面：/tasks',
        '对应接口：GET /customers、POST /customers/:id/assign、POST /customers/:id/recycle',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g4-s1',
      items: ['进 `/tasks`', '点「分配」填业务员 ID', '需要释放时点「回收」填原因码'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g4-s1',
      items: ['回收原因码**可选**', '分配/回收走 `version` 乐观锁'],
    },
  ],
  relatedPages: ['/tasks'],
  relatedApis: ['/customers'],
  updatedAt: '2026-12-08',
};

export const customerPoolChapters: readonly GuideChapter[] = [G2_CHAPTER, G3_CHAPTER, G4_CHAPTER];
