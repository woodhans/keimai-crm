/**
 * CH-54：沟通记录「时间范围」快捷选项与业务员下拉口径（纯逻辑，便于单测）。
 *
 * 时间边界按本地时区自然日 / 自然月计算，左闭右闭（含起止毫秒）。
 */

import dayjs from 'dayjs';
import { ROLE } from '@keimai/shared';
import type { UserItem } from '../../api/users';

export const TIME_RANGE_PRESETS = ['today', 'yesterday', 'thisMonth', 'lastMonth'] as const;
export type TimeRangePreset = (typeof TIME_RANGE_PRESETS)[number];

export const TIME_RANGE_OPTIONS: readonly { readonly value: TimeRangePreset; readonly label: string }[] = [
  { value: 'today', label: '今天' },
  { value: 'yesterday', label: '昨天' },
  { value: 'thisMonth', label: '本月' },
  { value: 'lastMonth', label: '上个月' },
];

export interface TimeRange {
  readonly fromMs: number;
  readonly toMs: number;
}

/** 计算快捷时间范围；传入 undefined（全部）返回 null。 */
export function timeRangeOf(
  preset: TimeRangePreset | undefined,
  now: Date = new Date(),
): TimeRange | null {
  if (preset === undefined) return null;
  const base = dayjs(now);
  switch (preset) {
    case 'today':
      return {
        fromMs: base.startOf('day').valueOf(),
        toMs: base.endOf('day').valueOf(),
      };
    case 'yesterday': {
      const day = base.subtract(1, 'day');
      return { fromMs: day.startOf('day').valueOf(), toMs: day.endOf('day').valueOf() };
    }
    case 'thisMonth':
      return {
        fromMs: base.startOf('month').valueOf(),
        toMs: base.endOf('month').valueOf(),
      };
    case 'lastMonth': {
      const month = base.subtract(1, 'month');
      return { fromMs: month.startOf('month').valueOf(), toMs: month.endOf('month').valueOf() };
    }
  }
}

/** 可选业务员：ADMIN 全量（含主管），SUPERVISOR 仅下辖业务员，SALES 仅本人。 */
export function salesFilterOptions(
  users: readonly UserItem[],
  role: string | null,
  currentUserId: number | null,
): readonly { readonly value: number; readonly label: string }[] {
  if (role === ROLE.ADMIN) {
    return users
      .filter((u) => u.role === ROLE.SALES || u.role === ROLE.SUPERVISOR)
      .map((u) => ({ value: u.id, label: `${u.name}（${u.role === ROLE.SUPERVISOR ? '主管' : '业务员'}）` }));
  }
  if (role === ROLE.SUPERVISOR) {
    return users
      .filter((u) => u.role === ROLE.SALES && u.supervisorId === currentUserId)
      .map((u) => ({ value: u.id, label: `${u.name}（${u.account}）` }));
  }
  if (currentUserId !== null) {
    return users
      .filter((u) => u.id === currentUserId)
      .map((u) => ({ value: u.id, label: `${u.name}（本人）` }));
  }
  return [];
}
