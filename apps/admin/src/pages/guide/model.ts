/**
 * 操作指南页的纯函数层：可见性判定、角色解析、目录构建。
 *
 * ★★ 两套角色语义**必须分函数隔离**（本模块最易实现错的一点）：
 *
 *   | 语义           | 判定方式                                   | 适用对象          | 函数         |
 *   |----------------|--------------------------------------------|-------------------|--------------|
 *   | **内容归属**   | **精确成员匹配** `roles.includes(role)`     | 章节 / 块        | `isVisible` |
 *   | **页面准入**   | **超集语义** `roleAllows` + `findRouteMeta`  | 关联页的目标页   | `selectLinks` |
 *
 *   混用会出两类错：超集推导内容可见性 ⇒ ADMIN 看到「只对本人生效」这类只对 SALES
 *   成立的措辞；精确匹配判定页面准入 ⇒ SALES 点了 ADMIN 独占页被 AuthGuard 静默打回。
 *
 * ★ 做成纯函数的原因：admin 包测试环境为 node（无 jsdom），
 *   纯函数是唯一低成本可测路径；且语义集中，杜绝页面里手写 `role === 'ADMIN'` 字面量
 *   （违反 shared 单一来源铁律）。
 */

import { ROLE, ROLE_DATA_SCOPE, roleAllows, type DataScope, type Role } from '@keimai/shared';

import { findRouteMeta } from '../../router/meta.ts';
import type { GuideChapter } from './types.ts';

/** 内容归属判定：**精确成员匹配**（不做超集推导）。roles 未声明 = 全部已登录角色可见。 */
export function isVisible(roles: readonly Role[] | undefined, role: Role | null): boolean {
  if (role === null) return false;
  if (roles === undefined) return true;
  return roles.includes(role);
}

/**
 * 关联页准入判定：**超集语义**，与 AuthGuard / AppShell 同源。
 *
 * 复用 `findRouteMeta()` + `roleAllows`（禁止另写字符串比较）；
 * 目标页 `requiredRole` 未设 ⇒ 登录即可进（如 /guide 自身）；
 * 无 meta 的 path ⇒ 不可解析，不渲染（避免死链）。
 */
export function selectLinks(chapter: GuideChapter, role: Role | null): readonly string[] {
  if (role === null) return [];
  return chapter.relatedPages.filter((path) => {
    const meta = findRouteMeta(path);
    if (meta === undefined) return false;
    if (meta.requiredRole === undefined) return true;
    return roleAllows(role, meta.requiredRole);
  });
}

/** 一级角色解析结果：角色可能为 null（解析全失败 ⇒ 只展示公共章节 + 提示重登）。 */
export interface ResolvedRole {
  readonly role: Role | null;
  /** 数据范围标签；role 为 null 时为 null。 */
  readonly dataScope: DataScope | null;
}

/**
 * F5 角色解析（**三级**）：
 *   1. store.role（正常登录路径的权威值）
 *   2. access token 的 JWT 载荷 role（★ 载荷明文可解，无需网络请求）
 *   3. null ⇒ 只展示公共章节 + 「请重新登录」提示
 *
 * 第 2 级**仅用于展示层降级**，不构成任何安全边界（前端过滤本就挡不住查看源码）。
 * 指南内容严禁出现口令、密钥、明文手机号样本、未公开话术/价格。
 */
export function resolveRole(storeRole: Role | null, accessToken: string | null): ResolvedRole {
  if (storeRole !== null) {
    return { role: storeRole, dataScope: ROLE_DATA_SCOPE[storeRole] };
  }
  const fromToken = readRoleFromToken(accessToken);
  if (fromToken !== null) {
    return { role: fromToken, dataScope: ROLE_DATA_SCOPE[fromToken] };
  }
  return { role: null, dataScope: null };
}

/**
 * 从 access token 的 JWT 载荷取 role（同步、零网络请求）。
 *
 * ⚠️ 载荷不可全信 —— 必须经 toRole() 收敛，未知值一律降级 SALES，
 *    **绝不因载荷异常放大权限**。type 非 access（refresh token）一律拒绝。
 *
 * base64url 解码：浏览器无 Buffer 时用 atob；Node（单测）用 Buffer。
 */
function readRoleFromToken(token: string | null): Role | null {
  if (token === null || token.length === 0) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const segment = parts[1];
  if (segment === undefined || segment.length === 0) return null;
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(padded, 'base64').toString('utf8')
        : decodeURIComponent(
            Array.from(atob(padded))
              .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
              .join(''),
          );
    const payload: unknown = JSON.parse(json);
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    if (record['type'] !== 'access') return null;
    const rawRole = record['role'];
    if (typeof rawRole !== 'string') return null;
    return toRole(rawRole);
  } catch {
    return null;
  }
}

/** 后端 role 是 string；此处收敛为 shared 的 Role，未知值降级为 SALES（与 stores/auth.ts 同口径）。 */
function toRole(value: string): Role {
  if (value === ROLE.ADMIN) return ROLE.ADMIN;
  if (value === ROLE.SUPERVISOR) return ROLE.SUPERVISOR;
  return ROLE.SALES;
}

/** 目录项（左侧 Anchor）。 */
export interface GuideTocItem {
  readonly id: string;
  readonly title: string;
}

/**
 * 构建左侧目录：**只列当前角色可见的章节**。
 *
 * 目录条目数必须 = 可见章节数（PRD 验收 41），不做「可见但不在目录」的子章节。
 * 顺序直接用内容源的数组顺序（内容源已按章节 id 排序），**此处不二次排序**。
 */
export function buildToc(chapters: readonly GuideChapter[], role: Role | null): GuideTocItem[] {
  return chapters
    .filter((chapter) => isVisible(chapter.roles, role))
    .map((chapter) => ({ id: chapter.id, title: chapter.title }));
}
