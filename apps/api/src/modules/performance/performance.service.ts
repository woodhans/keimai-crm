/**
 * 绩效结算服务。有效通话数**只读** call_session 已固化的
 * is_valid=1 AND is_counted_performance=1 聚合，绝不读 threshold_config。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  RECALC_TRIGGER,
  RULE_SCOPE,
  SETTLE_STATUS,
  type EventScope,
  type SettleStatus,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { EventBusService } from '../../common/events/event-bus.service';
import { PerformanceRecalcLogEntity, PerformanceResultEntity } from './performance.entity';
import {
  assertRecalcAllowed,
  assertSettleTransition,
  resolveMonthlyTarget,
  settleForMonth,
  type MonthlyTargetResolution,
} from './settlement.domain';
import { RuleService } from './rule.service';
import type { ResultListQuery } from './performance.dto';

export interface RecalcInput {
  readonly month: string;
  readonly salesId: number;
  readonly reason: string;
  readonly trigger: string;
  readonly operator: AuthenticatedUser;
}

@Injectable()
export class PerformanceService {
  constructor(
    @InjectRepository(PerformanceResultEntity)
    private readonly results: Repository<PerformanceResultEntity>,
    @InjectRepository(PerformanceRecalcLogEntity)
    private readonly recalcLogs: Repository<PerformanceRecalcLogEntity>,
    private readonly rules: RuleService,
    private readonly events: EventBusService,
    private readonly dataSource: DataSource,
  ) {}

  /** 从 B3 固化列统计有效通话；不读阈值配置、不重判。 */
  public async countValidCalls(month: string, salesId: number): Promise<number> {
    const rows = (await this.dataSource.query(
      `SELECT COUNT(*) AS n FROM call_session
        WHERE belong_month = ? AND sales_id = ? AND is_valid = 1 AND is_counted_performance = 1`,
      [month, salesId],
    )) as Array<{ n: number | string }>;
    return Number(rows[0]?.n ?? 0);
  }

  /** 解析 M_eff：USER 显式月 > USER 日 x 22 > GLOBAL 月。 */
  public async resolveTarget(month: string, salesId: number): Promise<MonthlyTargetResolution> {
    const global = await this.rules.current(month, RULE_SCOPE.GLOBAL, 0);
    let userMonthly: number | null = null;
    let userDaily: number | null = null;
    try {
      const user = await this.rules.current(month, RULE_SCOPE.USER, salesId);
      userMonthly = user.monthlyTarget;
      userDaily = user.dailyTarget;
    } catch (error) {
      if (!(error instanceof BizException) || error.code !== ERROR_CODE.NOT_FOUND) throw error;
    }
    return resolveMonthlyTarget({
      userMonthlyTarget: userMonthly,
      userDailyTarget: userDaily,
      globalMonthlyTarget: global.monthlyTarget ?? 660,
    });
  }

  /** 生成 / 重算当月 DRAFT；CONFIRMED / PAID 永不重算。 */
  public async recalc(input: RecalcInput): Promise<PerformanceResultEntity> {
    const existing = await this.results.findOne({
      where: { month: input.month, salesId: input.salesId, isCurrent: 1 },
    });
    if (existing !== null) assertRecalcAllowed(existing.status);

    const resolution = await this.resolveTarget(input.month, input.salesId);
    const global = await this.rules.current(input.month, RULE_SCOPE.GLOBAL, 0);
    const validCalls = await this.countValidCalls(input.month, input.salesId);
    const outcome = settleForMonth({
      validCalls,
      resolution,
      salaryAmount: global.salaryAmount,
      ruleScopeSnapshot:
        resolution.source === 'GLOBAL_MONTHLY' ? RULE_SCOPE.GLOBAL : RULE_SCOPE.USER,
    });

    if (existing === null) {
      const row = this.results.create({
        month: input.month,
        salesId: input.salesId,
        version: 1,
        isCurrent: 1,
        validCalls,
        monthlyTarget: outcome.monthlyTarget,
        monthlyTargetUsed: outcome.monthlyTarget,
        completionRate: outcome.completionRate,
        payableAmount: outcome.payableAmount,
        salaryAmount: outcome.salaryAmount,
        ruleSnapshot: outcome.ruleSnapshot,
        calcDetail: outcome.calcDetail,
        status: SETTLE_STATUS.DRAFT,
        resignPending: 0,
        adjustmentNote: null,
        prevVersionId: null,
        recalcReason: input.reason,
        confirmedBy: null,
        confirmedAt: null,
        paidBy: null,
        paidAt: null,
        voucherNo: null,
        ruleScopeSnapshot:
          resolution.source === 'GLOBAL_MONTHLY' ? RULE_SCOPE.GLOBAL : RULE_SCOPE.USER,
        dailyTargetSnapshot: resolution.dailyTargetSnapshot ?? global.dailyTarget ?? 30,
      });
      return this.results.save(row);
    }

    const before = this.snapshot(existing);
    existing.validCalls = validCalls;
    existing.monthlyTarget = outcome.monthlyTarget;
    existing.monthlyTargetUsed = outcome.monthlyTarget;
    existing.completionRate = outcome.completionRate;
    existing.payableAmount = outcome.payableAmount;
    existing.salaryAmount = outcome.salaryAmount;
    existing.ruleSnapshot = outcome.ruleSnapshot;
    existing.calcDetail = outcome.calcDetail;
    existing.recalcReason = input.reason;
    const saved = await this.results.save(existing);
    await this.recalcLogs.save(
      this.recalcLogs.create({
        resultId: saved.id,
        month: input.month,
        salesId: input.salesId,
        triggerType: input.trigger,
        beforeSnapshot: before,
        afterSnapshot: this.snapshot(saved),
        reason: input.reason,
        operatorId: input.operator.id,
        operatorRole: input.operator.role,
      }),
    );
    return saved;
  }

  /** 新版本：复制固化数值生成新的 DRAFT，旧行只摘 is_current，不改金额。 */
  public async newVersion(
    id: number,
    reason: string,
    operator: AuthenticatedUser,
  ): Promise<PerformanceResultEntity> {
    const old = await this.results.findOne({ where: { id } });
    if (old === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    old.isCurrent = 0;
    await this.results.save(old);

    const fresh = this.results.create({
      month: old.month,
      salesId: old.salesId,
      version: old.version + 1,
      isCurrent: 1,
      validCalls: old.validCalls,
      monthlyTarget: old.monthlyTarget,
      monthlyTargetUsed: old.monthlyTargetUsed,
      completionRate: old.completionRate,
      payableAmount: old.payableAmount,
      salaryAmount: old.salaryAmount,
      ruleSnapshot: old.ruleSnapshot,
      calcDetail: old.calcDetail,
      status: SETTLE_STATUS.DRAFT,
      resignPending: old.resignPending,
      adjustmentNote: old.adjustmentNote,
      prevVersionId: old.id,
      recalcReason: reason,
      confirmedBy: null,
      confirmedAt: null,
      paidBy: null,
      paidAt: null,
      voucherNo: null,
      ruleScopeSnapshot: old.ruleScopeSnapshot,
      dailyTargetSnapshot: old.dailyTargetSnapshot,
    });
    const saved = await this.results.save(fresh);
    await this.recalcLogs.save(
      this.recalcLogs.create({
        resultId: saved.id,
        month: saved.month,
        salesId: saved.salesId,
        triggerType: RECALC_TRIGGER.DISPUTE_NEW_DRAFT,
        beforeSnapshot: this.snapshot(old),
        afterSnapshot: this.snapshot(saved),
        reason,
        operatorId: operator.id,
        operatorRole: operator.role,
      }),
    );
    return saved;
  }

  /** 状态流转：任一回退或跳级 → 40915。 */
  public async transition(
    id: number,
    to: SettleStatus,
    operator: AuthenticatedUser,
    voucherNo?: string,
  ): Promise<PerformanceResultEntity> {
    const row = await this.results.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    assertSettleTransition(row.status, to);
    if (to === SETTLE_STATUS.CONFIRMED) {
      row.confirmedBy = operator.id;
      row.confirmedAt = new Date();
    }
    if (to === SETTLE_STATUS.PAID) {
      if ((voucherNo ?? '').trim().length === 0)
        throw new BizException(ERROR_CODE.VALIDATION_FAILED);
      row.paidBy = operator.id;
      row.paidAt = new Date();
      row.voucherNo = voucherNo ?? null;
    }
    row.status = to;
    const saved = await this.results.save(row);
    const scope: EventScope = { type: 'USER', id: saved.salesId };
    await this.events.publish(
      EVENT_NAME.PERFORMANCE_SETTLED,
      scope,
      { resultId: saved.id, month: saved.month, salesId: saved.salesId, status: saved.status },
      `perf:${saved.id}:${to}`,
      new Date().toISOString(),
    );
    return saved;
  }

  public async list(query: ResultListQuery): Promise<readonly PerformanceResultEntity[]> {
    const qb = this.results.createQueryBuilder('r');
    if (query.month !== undefined) qb.andWhere('r.month = :month', { month: query.month });
    if (query.salesId !== undefined)
      qb.andWhere('r.sales_id = :salesId', { salesId: query.salesId });
    if (query.status !== undefined) qb.andWhere('r.status = :status', { status: query.status });
    return qb
      .orderBy('r.month', 'DESC')
      .addOrderBy('r.version', 'DESC')
      .take(Math.min(query.limit ?? 200, 200))
      .getMany();
  }

  public async detail(id: number): Promise<PerformanceResultEntity> {
    const row = await this.results.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    return row;
  }

  private snapshot(row: PerformanceResultEntity): Record<string, unknown> {
    return {
      validCalls: row.validCalls,
      monthlyTarget: row.monthlyTarget,
      completionRate: row.completionRate,
      payableAmount: row.payableAmount,
      salaryAmount: row.salaryAmount,
      status: row.status,
      ruleSnapshot: row.ruleSnapshot,
      calcDetail: row.calcDetail,
    };
  }
}

export { settleForMonth as computeSettleOutcome };
