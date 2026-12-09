/**
 * 指南内容源 · 通用约定 / 首页看板 / 常见问题与错误码对照
 *
 * 文案逐字转写自 PRD（KM-PRD-2026-003 / CH-14 V2.3）§12.4.2 / §12.4.3 / §12.15 附录 E，
 * 未作润色或改写。roles 为字面量数组（ROLE.ADMIN 等），供静态校验脚本解析。
 *
 * relatedPages 为**章节级**（PRD §12.6.2 内容模型）：= 本章各小节关联页的并集，
 * 可达性按**章节 roles** 判定（PM 裁决），不做块级页面映射。
 */

import { ROLE } from '@keimai/shared';

import type { GuideChapter } from '../types.ts';

/** g0 登录、界面与通用约定 */
const G0_CHAPTER: GuideChapter = {
  id: 'g0',
  title: '登录、界面与通用约定',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: [
        '对应页面：/login',
        '对应接口：POST /auth/login、POST /auth/refresh、GET /auth/nonce、POST /auth/logout',
      ],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s1',
      items: [
        '在 `/login` 输入账号口令',
        '提交',
        '落地页由 `state.from` 决定，无 `from` 时默认 `/customers`',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s1',
      items: ['账号停用或口令错返回 `40101`', '**当前无连续失败锁定**（E5）'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s2',
      items: ['顶栏看角色标签与数据范围标签', '横向菜单按角色显示', '点「登出」清 token 回登录页'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s2',
      items: ['菜单项数随角色不同', 'F5 后其余菜单项可能不显示（既有缺陷，见 §12.5）'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s3',
      items: ['术语：归属 / 公共池 / 池状态 / 回流序号 / 乐观锁 `version` / 结算状态 / 模板四变量'],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g0-s3',
      items: ['四变量仅 `{客户姓名}` `{业务员姓名}` `{公司}` `{产品}`，一字不扩容'],
    },
  ],
  relatedPages: [],
  relatedApis: ['/auth/login', '/auth/refresh', '/auth/nonce', '/auth/logout'],
  updatedAt: '2026-12-08',
};

/** g1 首页看板与指标解读 */
const G1_CHAPTER: GuideChapter = {
  id: 'g1',
  title: '首页看板与指标解读',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      items: ['对应页面：/', '对应接口：GET /dashboard/daily、GET /dashboard/daily/snapshots'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g1-s1',
      items: [
        '进 `/`',
        '看 11 项指标卡',
        '看接通率/跟进率进度条、回流与标签分布、待补录',
        '看 Top10 业务员有效通话',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR],
      sectionId: 'g1-s1',
      items: [
        'ADMIN 全量 / SUPERVISOR 所辖',
        '**数据在进入页面时加载。若怀疑数据不是最新，以重新加载页面后的结果为准。**',
      ],
    },
  ],
  relatedPages: ['/'],
  relatedApis: ['/dashboard/daily', '/dashboard/daily/snapshots'],
  updatedAt: '2026-12-08',
};

/** g13 常见问题与错误码对照 */
const G13_CHAPTER: GuideChapter = {
  id: 'g13',
  title: '常见问题与错误码对照',
  roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
  blocks: [
    {
      kind: 'what',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      items: ['对应页面：本页（不跳转到其它页面）', '对应接口：引用 shared 既有 ERROR_CODE'],
    },
    {
      kind: 'how',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g13-s1',
      items: [
        '按错误码查处理建议：`40910` 抢领冲突 / `40911` 冷却 / `40916` 跟进重复 / `40921` 公共模板不可删 / `42204` 系统标签不可改 / `42206` 跟进校验 / `40302` 数据范围越权',
      ],
    },
    {
      kind: 'caution',
      roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES],
      sectionId: 'g13-s1',
      items: ['错误码取 `shared` 既有 `ERROR_CODE`，**指南不新增任何错误码**'],
    },
  ],
  relatedPages: [],
  relatedApis: [],
  updatedAt: '2026-12-08',
};

export const commonChapters: readonly GuideChapter[] = [G0_CHAPTER, G1_CHAPTER, G13_CHAPTER];
