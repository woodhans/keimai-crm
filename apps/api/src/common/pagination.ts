/**
 * CH-25 兼容式分页包装器。
 *
 * 设计：各 service.list() 返回全量数组 T[]；controller 在带 page/pageSize 参数时
 * 用本工具切片为 {items,total,page,pageSize}，不带参数时原样返回数组 —— 既有
 * 单测、APP 端、内部调用零破坏（KM-PRD-2026-005 / CH-25）。
 */

import { paginateArray, type PageQuery } from '@keimai/shared';

/**
 * 对返回数组的 service promise 做兼容分页。
 * - page/pageSize 均未提供 ⇒ 返回原数组（老契约）
 * - 任一提供 ⇒ 返回 Paginated（新契约）
 */
export async function withPagination<T>(
  source: readonly T[] | Promise<readonly T[]>,
  query: PageQuery,
): Promise<readonly T[] | ReturnType<typeof paginateArray<T>>> {
  const items = await source;
  if (query.page === undefined && query.pageSize === undefined) return items;
  return paginateArray(items, query);
}

/** 从字符串 query 参数解析页码（undefined 表示未提供）。 */
export function parsePageParam(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : undefined;
}
