/**
 * 通用分页契约（KM-PRD-2026-005 / CH-25）。
 *
 * 设计口径：
 * - page 从 1 起；pageSize 默认 20、上限 200（超出按 200 截断）。
 * - data 内统一返回 { items, total, page, pageSize }；total 为过滤后的真实总数。
 * - 兼容：后端接口在不带 page/pageSize 时仍返回原数组（老调用/A PP 端零破坏）。
 */

/** 分页查询参数（所有列表接口共用；各模块可 extends 后追加自己的筛选字段）。 */
export interface PageQuery {
  readonly page?: number;
  readonly pageSize?: number;
}

/** 分页结果（放在 ApiEnvelope.data 内）。 */
export interface Paginated<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** 默认分页参数。 */
export const PAGINATION_DEFAULTS = {
  page: 1,
  pageSize: 20,
  maxPageSize: 200,
} as const;

/** 归一化分页参数：page≥1、1≤pageSize≤200。 */
export function normalizePageQuery(query: PageQuery = {}): { page: number; pageSize: number } {
  const rawPage = Number(query.page ?? PAGINATION_DEFAULTS.page);
  const rawSize = Number(query.pageSize ?? PAGINATION_DEFAULTS.pageSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : PAGINATION_DEFAULTS.page;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1
      ? Math.min(Math.floor(rawSize), PAGINATION_DEFAULTS.maxPageSize)
      : PAGINATION_DEFAULTS.pageSize;
  return { page, pageSize };
}

/** 对内存数组做分页（兼容式包装：service 返回数组，controller 层切片）。 */
export function paginateArray<T>(items: readonly T[], query: PageQuery = {}): Paginated<T> {
  const { page, pageSize } = normalizePageQuery(query);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total: items.length,
    page,
    pageSize,
  };
}
