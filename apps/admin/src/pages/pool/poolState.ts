/** CH-57：公共池筛选条件与页码记忆（sessionStorage，切页签/路由后返回自动恢复）。 */

export interface PoolViewState {
  readonly page: number;
  readonly pageSize: number;
  readonly nameFilter: string;
  readonly addressFilter: string;
  readonly industryFilter: string;
}

export const DEFAULT_POOL_VIEW_STATE: PoolViewState = {
  page: 1,
  pageSize: 20,
  nameFilter: '',
  addressFilter: '',
  industryFilter: '',
};

export const POOL_VIEW_STATE_KEY = 'km_pool_view_state';

export function readPoolViewState(fallbackPageSize = 20): PoolViewState {
  const base = { ...DEFAULT_POOL_VIEW_STATE, pageSize: fallbackPageSize };
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.sessionStorage.getItem(POOL_VIEW_STATE_KEY);
    if (raw === null) return base;
    const parsed = JSON.parse(raw) as Partial<PoolViewState>;
    return {
      page: typeof parsed.page === 'number' && Number.isInteger(parsed.page) && parsed.page > 0
        ? parsed.page
        : base.page,
      pageSize:
        typeof parsed.pageSize === 'number' &&
        Number.isInteger(parsed.pageSize) &&
        parsed.pageSize > 0
          ? parsed.pageSize
          : base.pageSize,
      nameFilter: typeof parsed.nameFilter === 'string' ? parsed.nameFilter : '',
      addressFilter: typeof parsed.addressFilter === 'string' ? parsed.addressFilter : '',
      industryFilter: typeof parsed.industryFilter === 'string' ? parsed.industryFilter : '',
    };
  } catch {
    return base;
  }
}

export function savePoolViewState(state: PoolViewState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(POOL_VIEW_STATE_KEY, JSON.stringify(state));
  } catch {
    // 隐私模式 / 存储配额不可用时不阻断页面。
  }
}

export function clearPoolViewState(fallbackPageSize = 20): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(POOL_VIEW_STATE_KEY);
  } catch {
    // 同上。
  }
  savePoolViewState({ ...DEFAULT_POOL_VIEW_STATE, pageSize: fallbackPageSize });
}

/**
 * CH-59：公共池手机号只取明文，任何含 * 的脱敏串一律不展示。
 * 依次兼容 phonePlainList / phonePlain / phones / phoneMask 四种下发形式。
 */
export function poolPhoneLines(row: {
  readonly phonePlain?: string | null;
  readonly phonePlainList?: readonly string[];
  readonly phoneMask?: string | null;
  readonly phones?: readonly string[];
}): readonly string[] {
  const clean = (values: readonly string[]): readonly string[] =>
    values.map((v) => v.trim()).filter((v) => v.length > 0 && !v.includes('*'));
  const split = (value: string | null | undefined): readonly string[] =>
    value === null || value === undefined ? [] : clean(value.split(';'));
  return [
    clean(row.phonePlainList ?? []),
    split(row.phonePlain),
    clean(row.phones ?? []),
    split(row.phoneMask),
  ].find((list) => list.length > 0) ?? [];
}
