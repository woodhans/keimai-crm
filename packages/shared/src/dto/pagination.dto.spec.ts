/** CH-25 分页工具单测（KM-PRD-2026-005）。 */

import { describe, expect, it } from 'vitest';
import {
  PAGINATION_DEFAULTS,
  normalizePageQuery,
  paginateArray,
} from './pagination.dto';

describe('normalizePageQuery', () => {
  it('默认值：page=1 / pageSize=20', () => {
    expect(normalizePageQuery()).toEqual({ page: 1, pageSize: 20 });
    expect(normalizePageQuery({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('pageSize 上限截断到 200', () => {
    expect(normalizePageQuery({ page: 1, pageSize: 9999 }).pageSize).toBe(
      PAGINATION_DEFAULTS.maxPageSize,
    );
  });

  it('非法值回退默认：page<1 / NaN / pageSize=0', () => {
    expect(normalizePageQuery({ page: 0, pageSize: 0 })).toEqual({ page: 1, pageSize: 20 });
    expect(normalizePageQuery({ page: Number.NaN, pageSize: -5 })).toEqual({ page: 1, pageSize: 20 });
  });

  it('小数向下取整', () => {
    expect(normalizePageQuery({ page: 2.9, pageSize: 10.7 })).toEqual({ page: 2, pageSize: 10 });
  });
});

describe('paginateArray', () => {
  const items = Array.from({ length: 25 }, (_, i) => i + 1);

  it('第一页 20 条，total=25', () => {
    const r = paginateArray(items, { page: 1, pageSize: 20 });
    expect(r.items).toHaveLength(20);
    expect(r.items[0]).toBe(1);
    expect(r.items[19]).toBe(20);
    expect(r.total).toBe(25);
    expect(r.page).toBe(1);
    expect(r.pageSize).toBe(20);
  });

  it('第二页剩余 5 条', () => {
    const r = paginateArray(items, { page: 2, pageSize: 20 });
    expect([...r.items]).toEqual([21, 22, 23, 24, 25]);
    expect(r.total).toBe(25);
  });

  it('越界页返回空数组但 total 仍为真实值', () => {
    const r = paginateArray(items, { page: 99, pageSize: 20 });
    expect(r.items).toHaveLength(0);
    expect(r.total).toBe(25);
  });

  it('空数组', () => {
    const r = paginateArray([], { page: 1, pageSize: 20 });
    expect(r.items).toHaveLength(0);
    expect(r.total).toBe(0);
  });

  it('不修改原数组', () => {
    const copy = [...items];
    paginateArray(items, { page: 2, pageSize: 10 });
    expect(items).toEqual(copy);
  });
});
