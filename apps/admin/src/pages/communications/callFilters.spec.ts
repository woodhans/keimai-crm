import { describe, expect, it } from 'vitest';
import { ROLE } from '@keimai/shared';
import type { UserItem } from '../../api/users';
import { salesFilterOptions, timeRangeOf } from './callFilters';

function makeUser(overrides: Partial<UserItem> & { id: number; name: string }): UserItem {
  return {
    account: `u${overrides.id}`,
    phone: null,
    simPhones: null,
    role: ROLE.SALES,
    status: 1,
    supervisorId: null,
    supervisorName: null,
    createdAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

describe('CH-54 callFilters', () => {
  const now = new Date('2026-12-26T14:30:00+08:00');

  it('today 覆盖当天自然日', () => {
    const range = timeRangeOf('today', now);
    expect(range).not.toBeNull();
    expect(new Date(range!.fromMs).toLocaleDateString('zh-CN')).toBe('2026/12/26');
    expect(range!.toMs - range!.fromMs).toBe(24 * 60 * 60 * 1000 - 1);
  });

  it('yesterday 覆盖前一天自然日且紧邻 today', () => {
    const today = timeRangeOf('today', now)!;
    const yesterday = timeRangeOf('yesterday', now)!;
    expect(yesterday.toMs + 1).toBe(today.fromMs);
    expect(today.toMs - yesterday.fromMs).toBe(2 * 24 * 60 * 60 * 1000 - 1);
  });

  it('thisMonth 与 lastMonth 跨月正确（含 1 月回溯）', () => {
    const thisMonth = timeRangeOf('thisMonth', now)!;
    const lastMonth = timeRangeOf('lastMonth', now)!;
    expect(lastMonth.toMs + 1).toBe(thisMonth.fromMs);
    const jan = timeRangeOf('lastMonth', new Date('2026-01-15T10:00:00+08:00'))!;
    expect(new Date(jan.fromMs).getFullYear()).toBe(2025);
    expect(new Date(jan.fromMs).getMonth()).toBe(11);
  });

  it('undefined 返回 null（全部时间）', () => {
    expect(timeRangeOf(undefined, now)).toBeNull();
  });

  it('ADMIN 可选所有业务员与主管，SUPERVISOR 仅下辖业务员，SALES 仅本人', () => {
    const users = [
      makeUser({ id: 1, name: '管理员', role: ROLE.ADMIN }),
      makeUser({ id: 11, name: '肖主管', role: ROLE.SUPERVISOR }),
      makeUser({ id: 4, name: '陈彩云', role: ROLE.SALES, supervisorId: 11 }),
      makeUser({ id: 5, name: '罗伟民', role: ROLE.SALES, supervisorId: 12 }),
    ];
    expect(salesFilterOptions(users, ROLE.ADMIN, 1).map((o) => o.value)).toEqual([11, 4, 5]);
    expect(salesFilterOptions(users, ROLE.SUPERVISOR, 11).map((o) => o.value)).toEqual([4]);
    expect(salesFilterOptions(users, ROLE.SALES, 4).map((o) => o.value)).toEqual([4]);
  });
});
