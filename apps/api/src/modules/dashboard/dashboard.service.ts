/**
 * 看板服务：实时值按 SQL 现算（请求时才算，零轮询），
 * J-02 每日 00:30 把前一日指标固化到 dashboard_daily_snapshot（幂等）。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EVENT_NAME, type EventScope } from '@keimai/shared';
import { EventBusService } from '../../common/events/event-bus.service';
import { DashboardDailySnapshotEntity } from './dashboard.entity';
import { connectRate, followUpRate } from './dashboard.domain';

export interface DashboardScope {
  readonly scopeType: 'GLOBAL' | 'DEPT' | 'USER';
  readonly scopeId: number;
}

export interface DailyMetrics {
  readonly statDate: string;
  readonly scope: DashboardScope;
  readonly m01_new_customers: number;
  readonly m02_valid_calls: number;
  readonly m03_total_calls: number;
  readonly m04_connect_rate: string;
  readonly m05_returned_customers: number;
  readonly m06_biz_tag_new: number;
  readonly m07_sales_ranking: unknown[];
  readonly m08_perf_progress: unknown[];
  readonly m09_pool_total: number;
  readonly m09_pool_returned: number;
  readonly m09_pool_never_assigned: number;
  readonly m10_wechat_passed: number;
  readonly m11_follow_up_rate: string;
  readonly m11_pending_supplement: number;
}

interface CountRow {
  readonly n: number | string;
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(DashboardDailySnapshotEntity)
    private readonly snapshotRepo: Repository<DashboardDailySnapshotEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventBusService,
  ) {}

  /** 实时计算 11 项；所有口径均来自真实表列，B3 判定只读固化列。 */
  public async daily(statDate: string, scope: DashboardScope): Promise<DailyMetrics> {
    const salesFilter =
      scope.scopeType === 'USER'
        ? 'AND sales_id = ?'
        : scope.scopeType === 'DEPT'
          ? 'AND sales_id IN (SELECT id FROM sys_user WHERE supervisor_id = ?)'
          : '';
    const params = scope.scopeType === 'GLOBAL' ? [statDate] : [statDate, scope.scopeId];

    const m01 = await this.count(
      'SELECT COUNT(DISTINCT phone_hash) AS n FROM customer WHERE DATE(created_at) = ?',
      [statDate],
    );
    const m02 = await this.count(
      `SELECT COUNT(*) AS n FROM call_session WHERE DATE(dial_at) = ? AND is_valid = 1 ${salesFilter}`,
      params,
    );
    const m03 = await this.count(
      `SELECT COUNT(*) AS n FROM call_session WHERE DATE(dial_at) = ?
        AND queue_type NOT IN ('EXCLUDED','EXCEPTION') ${salesFilter}`,
      params,
    );
    const m05 = await this.count(
      'SELECT COUNT(DISTINCT customer_id) AS n FROM pool_return_record WHERE DATE(returned_at) = ?',
      [statDate],
    );
    const m06 = await this.count(
      "SELECT COUNT(*) AS n FROM customer_biz_tag WHERE DATE(created_at) = ? AND status = 'ACTIVE'",
      [statDate],
    );
    const m09Total = await this.count('SELECT COUNT(*) AS n FROM customer WHERE owner_id IS NULL');
    const m09Returned = await this.count(
      'SELECT COUNT(*) AS n FROM customer WHERE owner_id IS NULL AND pool_return_seq > 0',
    );
    const m09Never = await this.count(
      'SELECT COUNT(*) AS n FROM customer WHERE owner_id IS NULL AND never_assigned_flag = 1',
    );
    const m10 = await this.count(
      "SELECT COUNT(DISTINCT customer_id) AS n FROM verification_record WHERE status = 'PASSED' AND DATE(finish_time) = ?",
      [statDate],
    );
    const m11Pending = await this.count(
      'SELECT COUNT(*) AS n FROM follow_up WHERE is_supplemented = 0 AND DATE(created_at) = ?',
      [statDate],
    );
    const m11Total = await this.count(
      'SELECT COUNT(*) AS n FROM follow_up WHERE DATE(created_at) = ?',
      [statDate],
    );

    const ranking = await this.dataSource.query(
      `SELECT sales_id AS salesId, COUNT(*) AS validCalls FROM call_session
        WHERE DATE(dial_at) = ? AND is_valid = 1
        GROUP BY sales_id ORDER BY validCalls DESC LIMIT 10`,
      [statDate],
    );
    const progress = await this.dataSource.query(
      `SELECT sales_id AS salesId, month, completion_rate AS completionRate
        FROM performance_result WHERE is_current = 1 AND status = 'DRAFT' LIMIT 200`,
    );

    return {
      statDate,
      scope,
      m01_new_customers: m01,
      m02_valid_calls: m02,
      m03_total_calls: m03,
      m04_connect_rate: connectRate(m02, m03),
      m05_returned_customers: m05,
      m06_biz_tag_new: m06,
      m07_sales_ranking: ranking as unknown[],
      m08_perf_progress: progress as unknown[],
      m09_pool_total: m09Total,
      m09_pool_returned: m09Returned,
      m09_pool_never_assigned: m09Never,
      m10_wechat_passed: m10,
      m11_follow_up_rate: followUpRate(m11Total - m11Pending, m11Total),
      m11_pending_supplement: m11Pending,
    };
  }

  /** 固化前一日快照：uk_date_scope 命中即原样返回（J-02 幂等）。 */
  public async freeze(
    statDate: string,
    scope: DashboardScope,
  ): Promise<DashboardDailySnapshotEntity> {
    const existing = await this.snapshotRepo.findOne({
      where: {
        statDate,
        scopeType: scope.scopeType,
        scopeId: scope.scopeId,
      },
    });
    if (existing !== null) return existing;

    const m = await this.daily(statDate, scope);
    const row = this.snapshotRepo.create({
      statDate,
      scopeType: scope.scopeType,
      scopeId: scope.scopeId,
      m01NewCustomers: m.m01_new_customers,
      m02ValidCalls: m.m02_valid_calls,
      m03TotalCalls: m.m03_total_calls,
      m04ConnectRate: m.m04_connect_rate,
      m05ReturnedCustomers: m.m05_returned_customers,
      m06BizTagNew: m.m06_biz_tag_new,
      m07SalesRanking: m.m07_sales_ranking,
      m08PerfProgress: m.m08_perf_progress,
      m09PoolTotal: m.m09_pool_total,
      m09PoolReturned: m.m09_pool_returned,
      m09PoolNeverAssigned: m.m09_pool_never_assigned,
      m10WechatPassed: m.m10_wechat_passed,
      m11FollowUpRate: m.m11_follow_up_rate,
      m11PendingSupplement: m.m11_pending_supplement,
      detail: { source: 'J-02', generatedAt: new Date().toISOString() },
      snapshotAt: new Date(),
    });
    const saved = await this.snapshotRepo.save(row);

    const eventScope: EventScope =
      scope.scopeType === 'GLOBAL'
        ? { type: 'GLOBAL', id: 0 }
        : { type: scope.scopeType, id: scope.scopeId };
    await this.events.publish(
      EVENT_NAME.DASHBOARD_INCREMENT,
      eventScope,
      { statDate, scopeType: scope.scopeType, scopeId: scope.scopeId, snapshotId: saved.id },
      `dash:${statDate}:${scope.scopeType}:${scope.scopeId}`,
      new Date().toISOString(),
    );
    return saved;
  }

  /** 已固化快照列表：date 降序，最多 200 行。 */
  public async snapshots(
    scope: DashboardScope,
    from?: string,
    to?: string,
  ): Promise<readonly DashboardDailySnapshotEntity[]> {
    const qb = this.snapshotRepo
      .createQueryBuilder('s')
      .where('s.scope_type = :scopeType', { scopeType: scope.scopeType })
      .andWhere('s.scope_id = :scopeId', { scopeId: scope.scopeId });
    if (from !== undefined) qb.andWhere('s.stat_date >= :from', { from });
    if (to !== undefined) qb.andWhere('s.stat_date <= :to', { to });
    return qb.orderBy('s.stat_date', 'DESC').take(200).getMany();
  }

  private async count(sql: string, params: readonly unknown[] = []): Promise<number> {
    const rows = (await this.dataSource.query(sql, [...params])) as CountRow[];
    return Number(rows[0]?.n ?? 0);
  }
}
