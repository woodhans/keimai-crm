/**
 * model.ts 纯函数单测 —— 重点验证**两套角色语义隔离**。
 *
 * 内容归属 = 精确匹配（isVisible）；页面准入 = 超集语义（selectLinks）。
 * 这两者混用是本模块最易实现错的点，故用单测锁定。
 */

import { describe, expect, it } from 'vitest';
import { ROLE } from '@keimai/shared';

import { buildToc, isVisible, resolveRole, selectLinks } from './model';
import type { GuideChapter } from './types';

function chapter(partial: Partial<GuideChapter>): GuideChapter {
  return {
    id: 'g0',
    title: '测试章',
    roles: [ROLE.ADMIN],
    blocks: [],
    relatedPages: [],
    relatedApis: [],
    updatedAt: '2026-12-08',
    ...partial,
  };
}

/** 构造一个签名无关的 JWT（payload 段可解即可，本模块不校验签名）。 */
function makeToken(payload: Record<string, unknown>): string {
  const base64url = Buffer.from(JSON.stringify(payload), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `h.${base64url}.s`;
}

describe('isVisible（内容归属 · 精确匹配）', () => {
  it('roles 包含该角色 → 可见', () => {
    expect(isVisible([ROLE.ADMIN, ROLE.SUPERVISOR], ROLE.SUPERVISOR)).toBe(true);
  });

  it('roles 不含该角色 → 不可见（**不做超集推导**）', () => {
    // ADMIN 权限超集含 SUPERVISOR，但**内容归属**不走超集：ADMIN 不看 SALES 专属块。
    expect(isVisible([ROLE.SALES], ROLE.ADMIN)).toBe(false);
    expect(isVisible([ROLE.SUPERVISOR], ROLE.SALES)).toBe(false);
  });

  it('roles 未声明 → 全部已登录角色可见', () => {
    expect(isVisible(undefined, ROLE.SALES)).toBe(true);
    expect(isVisible(undefined, ROLE.ADMIN)).toBe(true);
  });

  it('role 为 null → 一律不可见（不展示任何角色专属章节）', () => {
    expect(isVisible([ROLE.ADMIN], null)).toBe(false);
    expect(isVisible(undefined, null)).toBe(false);
  });
});

describe('selectLinks（页面准入 · 超集语义）', () => {
  it('保留当前角色可达的关联页', () => {
    const c = chapter({ roles: [ROLE.ADMIN], relatedPages: ['/customers'] });
    expect(selectLinks(c, ROLE.ADMIN)).toEqual(['/customers']);
    expect(selectLinks(c, ROLE.SALES)).toEqual(['/customers']); // /customers 是 ROLE.SALES 门槛
  });

  it('**过滤掉**当前角色不可达的关联页（整条不渲染）', () => {
    // /logs 门槛为 ROLE.SUPERVISOR，SALES 不可达 ⇒ 必须被滤掉。
    const c = chapter({ roles: [ROLE.SALES], relatedPages: ['/logs', '/customers'] });
    expect(selectLinks(c, ROLE.SALES)).toEqual(['/customers']);
  });

  it('目标页未设 requiredRole（如 /guide 自身）⇒ 登录即可达', () => {
    const c = chapter({ roles: [ROLE.SALES], relatedPages: ['/guide'] });
    expect(selectLinks(c, ROLE.SALES)).toEqual(['/guide']);
  });

  it('无 meta 的 path ⇒ 不渲染（避免死链）', () => {
    const c = chapter({ roles: [ROLE.ADMIN], relatedPages: ['/login', '/nope'] });
    expect(selectLinks(c, ROLE.ADMIN)).toEqual([]);
  });

  it('role 为 null ⇒ 一律无可达链接', () => {
    const c = chapter({ roles: [ROLE.ADMIN], relatedPages: ['/customers'] });
    expect(selectLinks(c, null)).toEqual([]);
  });
});

describe('resolveRole（F5 三级角色解析）', () => {
  it('第 1 级：store.role 优先', () => {
    const r = resolveRole(ROLE.ADMIN, null);
    expect(r.role).toBe(ROLE.ADMIN);
    expect(r.dataScope).toBe('ALL');
  });

  it('第 2 级：store 为 null 时解 JWT 载荷', () => {
    const token = makeToken({ sub: 1, account: 'a', role: 'SUPERVISOR', type: 'access' });
    const r = resolveRole(null, token);
    expect(r.role).toBe(ROLE.SUPERVISOR);
    expect(r.dataScope).toBe('SUPERVISED');
  });

  it('第 3 级：全失败 → role 与 dataScope 均为 null（展示公共章节 + 提示重登）', () => {
    expect(resolveRole(null, null).role).toBeNull();
    expect(resolveRole(null, null).dataScope).toBeNull();
    expect(resolveRole(null, 'garbage').role).toBeNull();
  });

  it('载荷 role 未知 → 降级 SALES（不放大权限）', () => {
    const token = makeToken({ sub: 1, account: 'a', role: 'ROOT', type: 'access' });
    expect(resolveRole(null, token).role).toBe(ROLE.SALES);
  });

  it('载荷 type 非 access → 不采信（拒绝 refresh token）', () => {
    const token = makeToken({ sub: 1, account: 'a', role: 'ADMIN', type: 'refresh' });
    expect(resolveRole(null, token).role).toBeNull();
  });
});

describe('buildToc（目录）', () => {
  it('只列当前角色可见章节，条目数 = 可见章节数', () => {
    const chapters = [
      chapter({ id: 'g0', roles: [ROLE.ADMIN, ROLE.SUPERVISOR, ROLE.SALES] }),
      chapter({ id: 'g1', roles: [ROLE.ADMIN, ROLE.SUPERVISOR] }),
      chapter({ id: 'g11', roles: [ROLE.ADMIN] }),
    ];
    expect(buildToc(chapters, ROLE.ADMIN)).toHaveLength(3);
    expect(buildToc(chapters, ROLE.SUPERVISOR)).toHaveLength(2);
    expect(buildToc(chapters, ROLE.SALES)).toHaveLength(1);
  });

  it('role 为 null ⇒ 目录为空', () => {
    const chapters = [chapter({ roles: [ROLE.ADMIN] })];
    expect(buildToc(chapters, null)).toHaveLength(0);
  });

  it('保持内容源给定的数组顺序（不二次排序）', () => {
    const chapters = [
      chapter({ id: 'g13', title: '常见问题' }),
      chapter({ id: 'g0', title: '通用约定' }),
    ];
    expect(buildToc(chapters, ROLE.ADMIN).map((i) => i.id)).toEqual(['g13', 'g0']);
  });
});
