/** 定时任务幂等与时序单测：月份/日期边界正确，重复执行不产生第二份产物。 */

import { describe, expect, it, vi } from 'vitest';
import { MonthlyDraftJob, previousMonth } from './jobs/monthly-draft.job';
import { DailySnapshotJob, previousDay } from './jobs/daily-snapshot.job';
import { SETTLE_STATUS } from '@keimai/shared';

describe('J-01 月份边界与幂等', () => {
  it('1 月的上一个月是去年 12 月；6 月的上一个月是 5 月', () => {
    expect(previousMonth(new Date('2026-01-15T10:00:00Z'))).toBe('2025-12');
    expect(previousMonth(new Date('2026-06-01T00:00:00Z'))).toBe('2026-05');
  });

  it('已有当前结算单的 sales 不再生成第二份 DRAFT', async () => {
    const performance = {
      list: vi.fn().mockResolvedValue([{ salesId: 7, status: SETTLE_STATUS.DRAFT }]),
      recalc: vi.fn().mockResolvedValue({ status: SETTLE_STATUS.DRAFT }),
    };
    const rules = { freezeBaseline: vi.fn().mockResolvedValue(undefined) };
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ sales_id: 7 }, { sales_id: 8 }]),
    };
    const job = new MonthlyDraftJob(performance as never, rules as never, dataSource as never);
    const created = await job.run('2026-05');
    expect(created).toBe(1);
    expect(performance.recalc).toHaveBeenCalledTimes(1);
    const firstCall = (performance.recalc as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(firstCall?.[0]?.salesId).toBe(8);
  });

  it('并发重入直接返回 0，不重复起任务', async () => {
    const performance = {
      list: vi.fn().mockResolvedValue([]),
      recalc: vi.fn().mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { status: SETTLE_STATUS.DRAFT };
      }),
    };
    const rules = { freezeBaseline: vi.fn().mockResolvedValue(undefined) };
    const dataSource = { query: vi.fn().mockResolvedValue([{ sales_id: 7 }]) };
    const job = new MonthlyDraftJob(performance as never, rules as never, dataSource as never);
    const [a, b] = await Promise.all([job.run('2026-05'), job.run('2026-05')]);
    expect([a, b].sort()).toEqual([0, 1]);
    expect(performance.recalc).toHaveBeenCalledTimes(1);
  });
});

describe('J-02 日期边界与幂等', () => {
  it('上海时区 00:30 固化的是前一天', () => {
    expect(previousDay(new Date('2026-05-01T00:30:00+08:00'))).toBe('2026-04-30');
  });

  it('重复执行仍逐个 scope 调用 freeze，但 freeze 自身按唯一键幂等', async () => {
    const freeze = vi.fn().mockResolvedValue({ id: 1 });
    const dashboard = { freeze };
    const dataSource = {
      query: vi
        .fn()
        .mockImplementation(async (sql: string) =>
          sql.includes('SUPERVISOR') ? [{ id: 2 }] : [{ id: 3 }],
        ),
    };
    const job = new DailySnapshotJob(dashboard as never, dataSource as never);
    expect(await job.run('2026-04-30')).toBe(3);
    expect(freeze).toHaveBeenCalledTimes(3);
    expect(freeze).toHaveBeenCalledWith('2026-04-30', { scopeType: 'GLOBAL', scopeId: 0 });
  });
});
