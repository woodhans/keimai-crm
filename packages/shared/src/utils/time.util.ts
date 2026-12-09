/**
 * 时间与时区工具（设计 §10.2）。
 * 全局唯一时区 Asia/Shanghai；DB 存墙钟 DATETIME(3)，API 传输 ISO 8601 +08:00。
 * 自然月 = 1 日 00:00:00 ~ 月末 23:59:59.999；归属月取自 dial_at 而非 reported_at，
 * 离线补传不改变归属月。客户端不得使用任何周期拉取，本文件不含调度逻辑。
 */

import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export const TIMEZONE = 'Asia/Shanghai' as const;
export const API_OFFSET = '+08:00' as const;
export const WALL_CLOCK_FORMAT = 'YYYY-MM-DD HH:mm:ss.SSS' as const;
export const MONTH_FORMAT = 'YYYY-MM' as const;
export const DATE_FORMAT = 'YYYY-MM-DD' as const;

export interface NaturalRange {
  readonly startWallClock: string;
  readonly endWallClock: string;
  readonly startIso: string;
  readonly endIso: string;
}

/** 当前 Asia/Shanghai 墙钟。 */
export function nowShanghaiWallClock(): string {
  return dayjs().tz(TIMEZONE).format(WALL_CLOCK_FORMAT);
}

/** 把任意可解析时间转成 Asia/Shanghai 墙钟字符串。 */
export function toShanghaiWallClock(value: string | number | Date): string {
  return dayjs(value).tz(TIMEZONE).format(WALL_CLOCK_FORMAT);
}

/** 把任意可解析时间转成 ISO 8601 +08:00 字符串。 */
export function toShanghaiIso(value: string | number | Date): string {
  return dayjs(value).tz(TIMEZONE).format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET;
}

/** 归属月 YYYY-MM，按通话实际发生时间计算。 */
export function belongMonthFromDialAt(dialAt: string | number | Date): string {
  return dayjs(dialAt).tz(TIMEZONE).format(MONTH_FORMAT);
}

/** 自然日 YYYY-MM-DD，按通话实际发生时间计算。 */
export function naturalDayFromDialAt(dialAt: string | number | Date): string {
  return dayjs(dialAt).tz(TIMEZONE).format(DATE_FORMAT);
}

/** 自然月边界（含首尾毫秒），用于结算与月内统计。 */
export function naturalMonthRange(month: string): NaturalRange {
  const start = dayjs(`${month}-01T00:00:00.000${API_OFFSET}`).tz(TIMEZONE).startOf('month');
  const end = start.endOf('month');
  return {
    startWallClock: start.format(WALL_CLOCK_FORMAT),
    endWallClock: end.format(WALL_CLOCK_FORMAT),
    startIso: start.format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET,
    endIso: end.format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET,
  };
}

/** 自然日边界（含首尾毫秒），用于看板 11 项。 */
export function naturalDayRange(date: string): NaturalRange {
  const start = dayjs(`${date}T00:00:00.000${API_OFFSET}`).tz(TIMEZONE).startOf('day');
  const end = start.endOf('day');
  return {
    startWallClock: start.format(WALL_CLOCK_FORMAT),
    endWallClock: end.format(WALL_CLOCK_FORMAT),
    startIso: start.format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET,
    endIso: end.format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET,
  };
}

/** 在墙钟时刻上追加小时数，返回 ISO 8601 +08:00（冷却期 / 链接失效用绝对时刻）。 */
export function addHoursIso(base: string | number | Date, hours: number): string {
  return dayjs(base).tz(TIMEZONE).add(hours, 'hour').format('YYYY-MM-DDTHH:mm:ss.SSS') + API_OFFSET;
}

/** 判断绝对时刻是否已过期；比较基于毫秒时间戳，不受展示格式影响。 */
export function isExpired(
  expireAt: string | number | Date,
  now: string | number | Date = Date.now(),
): boolean {
  return dayjs(expireAt).valueOf() <= dayjs(now).valueOf();
}

/** 月中修改的默认生效日：次月 1 日 00:00:00（Asia/Shanghai）。 */
export function nextMonthStartWallClock(from: string | number | Date): string {
  return dayjs(from).tz(TIMEZONE).add(1, 'month').startOf('month').format(WALL_CLOCK_FORMAT);
}
