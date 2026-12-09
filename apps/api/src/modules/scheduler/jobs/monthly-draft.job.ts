/**
 * J-01：每月 1 日 00:30 生成上月 DRAFT 结算单。
 * 幂等：同月同人已有当前结算单即跳过；绝不重算 CONFIRMED / PAID。
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { RECALC_TRIGGER, SETTLE_STATUS } from '@keimai/shared';
import { PerformanceService } from '../../performance/performance.service';
import { RuleService } from '../../performance/rule.service';

interface SalesRow {
  readonly sales_id: number;
}

@Injectable()
export class MonthlyDraftJob {
  private readonly logger = new Logger(MonthlyDraftJob.name);
  private running = false;

  constructor(
    private readonly performance: PerformanceService,
    private readonly rules: RuleService,
    private readonly dataSource: DataSource,
  ) {}

  // 每月 1 日 00:30（Asia/Shanghai 容器时区）
  @Cron('0 30 0 1 * *')
  public async handle(): Promise<void> {
    await this.run(previousMonth());
  }

  /** 暴露 month 入参供单测与手工补跑；重复执行不产生第二行。 */
  public async run(month: string): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      await this.rules.freezeBaseline(month, 30);
      const rows = (await this.dataSource.query(
        `SELECT DISTINCT sales_id FROM call_session WHERE belong_month = ? AND is_valid = 1`,
        [month],
      )) as SalesRow[];

      const existing = await this.performance.list({ month, limit: 1000 });
      const covered = new Set(existing.map((row) => row.salesId));
      let created = 0;
      for (const row of rows) {
        if (covered.has(row.sales_id)) continue;
        const draft = await this.performance.recalc({
          month,
          salesId: row.sales_id,
          reason: 'J-01 monthly draft generation',
          trigger: RECALC_TRIGGER.MANUAL_RECALC,
          operator: {
            id: 0,
            account: 'scheduler',
            role: 'ADMIN',
            supervisorId: null,
            tokenId: 'j-01',
          },
        });
        if (draft.status === SETTLE_STATUS.DRAFT) created += 1;
      }
      this.logger.log(`J-01 month=${month} created=${created} skipped=${rows.length - created}`);
      return created;
    } finally {
      this.running = false;
    }
  }
}

/** 上一个自然月 YYYY-MM（上海时区无关，按 UTC 取月份即可）。 */
export function previousMonth(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return month === 0 ? `${year - 1}-12` : `${year}-${String(month).padStart(2, '0')}`;
}
