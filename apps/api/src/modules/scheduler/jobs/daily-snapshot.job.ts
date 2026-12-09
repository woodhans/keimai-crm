/**
 * J-02：每日 00:30 固化前一日看板快照。
 * 幂等：DashboardService.freeze 以 uk_date_scope 命中即返回既有行，不重复写、不重复发事件。
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { DashboardService } from '../../dashboard/dashboard.service';

interface IdRow {
  readonly id: number;
}

@Injectable()
export class DailySnapshotJob {
  private readonly logger = new Logger(DailySnapshotJob.name);
  private running = false;

  constructor(
    private readonly dashboard: DashboardService,
    private readonly dataSource: DataSource,
  ) {}

  // 每日 00:30（Asia/Shanghai 容器时区）
  @Cron('0 30 0 * * *')
  public async handle(): Promise<void> {
    await this.run(previousDay());
  }

  /** 暴露 date 入参供单测与手工补跑；重复执行零新增。 */
  public async run(date: string): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let count = 0;
      await this.dashboard.freeze(date, { scopeType: 'GLOBAL', scopeId: 0 });
      count += 1;
      const supervisors = (await this.dataSource.query(
        "SELECT id FROM sys_user WHERE role = 'SUPERVISOR'",
      )) as IdRow[];
      for (const row of supervisors) {
        await this.dashboard.freeze(date, { scopeType: 'DEPT', scopeId: row.id });
        count += 1;
      }
      const sales = (await this.dataSource.query(
        "SELECT id FROM sys_user WHERE role = 'SALES'",
      )) as IdRow[];
      for (const row of sales) {
        await this.dashboard.freeze(date, { scopeType: 'USER', scopeId: row.id });
        count += 1;
      }
      this.logger.log(`J-02 date=${date} scopes=${count}`);
      return count;
    } finally {
      this.running = false;
    }
  }
}

/** 前一日 YYYY-MM-DD。 */
export function previousDay(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}
