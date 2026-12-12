/**
 * 统一的 Ant Design Table 分页配置（CH-27）。
 * 目的：所有列表页默认 20 条、用户可自选每页条数、展示真实总数与页数。
 * 翻页与切换每页条数都收敛到 onPageChange / onPageSizeChange 两个回调，
 * 切换每页条数时强制回到第 1 页，避免 page 越界导致空列表。
 */

import type { TablePaginationConfig } from 'antd';

/** 用户可选择的每页条数（含 CH-27 要求的 10 / 20）。 */
export const PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50, 100];

/** 统一默认每页条数。 */
export const DEFAULT_PAGE_SIZE = 20;

export interface PaginationController {
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange: (pageSize: number) => void;
}

/**
 * 生成表格分页配置。
 * - showSizeChanger 恒开，用户可自主选择每页条数；
 * - total 来自后端真实总数（接口须在带 page/pageSize 时返回 Paginated）；
 * - 切换每页条数时重置到第 1 页。
 */
export function tablePagination(ctrl: PaginationController): TablePaginationConfig {
  return {
    current: ctrl.page,
    pageSize: ctrl.pageSize,
    total: ctrl.total,
    showSizeChanger: true,
    pageSizeOptions: PAGE_SIZE_OPTIONS.map(String),
    showTotal: (total: number): string => `共 ${total} 条`,
    onChange: (next: number, nextSize: number): void => {
      if (nextSize !== ctrl.pageSize) {
        ctrl.onPageSizeChange(nextSize);
        ctrl.onPageChange(1);
        return;
      }
      if (next !== ctrl.page) ctrl.onPageChange(next);
    },
  };
}

/**
 * 本地全量数组的分页配置（字典 / 规则等小数据集，数据不过后端分页）。
 * antd 会自动按 current/pageSize 切片，total 传数组长度即可显示真实页数。
 */
export function localTablePagination(
  page: number,
  pageSize: number,
  total: number,
  onPageChange: (page: number) => void,
  onPageSizeChange: (pageSize: number) => void,
): TablePaginationConfig {
  return tablePagination({ page, pageSize, total, onPageChange, onPageSizeChange });
}
