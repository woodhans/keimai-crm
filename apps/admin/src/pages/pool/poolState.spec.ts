import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_POOL_VIEW_STATE,
  POOL_VIEW_STATE_KEY,
  clearPoolViewState,
  poolPhoneLines,
  readPoolViewState,
  savePoolViewState,
} from './poolState';

const store = new Map<string, string>();

describe('CH-57 公共池筛选与页码记忆', () => {
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { window: unknown }).window = {
      sessionStorage: {
        getItem: (key: string): string | null => store.get(key) ?? null,
        setItem: (key: string, value: string): void => {
          store.set(key, value);
        },
        removeItem: (key: string): void => {
          store.delete(key);
        },
        clear: (): void => store.clear(),
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('无缓存时返回默认值', () => {
    expect(readPoolViewState(20)).toEqual(DEFAULT_POOL_VIEW_STATE);
  });

  it('保存后可恢复筛选条件与页码', () => {
    const state = {
      page: 3,
      pageSize: 50,
      nameFilter: '张',
      addressFilter: '衡阳',
      industryFilter: '汽修服务',
    };
    savePoolViewState(state);
    expect(readPoolViewState(20)).toEqual(state);
  });

  it('损坏的缓存与非法数值安全降级', () => {
    store.set(POOL_VIEW_STATE_KEY, '{bad-json');
    expect(readPoolViewState(20)).toEqual(DEFAULT_POOL_VIEW_STATE);
    store.set(
      POOL_VIEW_STATE_KEY,
      JSON.stringify({ page: -1, pageSize: 'x', nameFilter: 123 }),
    );
    expect(readPoolViewState(20)).toEqual(DEFAULT_POOL_VIEW_STATE);
  });

  it('清空筛选后恢复默认态', () => {
    savePoolViewState({ page: 4, pageSize: 20, nameFilter: '李', addressFilter: '', industryFilter: '' });
    clearPoolViewState(20);
    expect(readPoolViewState(20)).toEqual(DEFAULT_POOL_VIEW_STATE);
  });
});

describe('CH-59 公共池手机号只显明文', () => {
  it('优先取 phonePlainList，其次拆分 phonePlain', () => {
    expect(poolPhoneLines({ phonePlainList: ['13800001111', '13900002222'] }))
      .toEqual(['13800001111', '13900002222']);
    expect(poolPhoneLines({ phonePlain: '13800001111;13900002222' }))
      .toEqual(['13800001111', '13900002222']);
  });

  it('仅下发明文 phoneMask/phones 时也能显示，含 * 一律过滤', () => {
    expect(poolPhoneLines({ phoneMask: '18974705588', phones: ['18974705588'] }))
      .toEqual(['18974705588']);
    expect(poolPhoneLines({ phoneMask: '181****1316', phones: ['181****1316'] })).toEqual([]);
    expect(poolPhoneLines({})).toEqual([]);
  });
});
