/**
 * 绩效规则：GLOBAL / USER 两级；月中修改默认次月 1 日生效；
 * valid_seconds 只能取月初 L2 基线快照，三重只读（DTO 白名单 / 本服务覆盖 / DB 触发器）。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ERROR_CODE, EVENT_NAME, RULE_SCOPE, SETTLE_MODE, type EventScope } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { EventBusService } from '../../common/events/event-bus.service';
import { PerformanceRuleEntity } from './performance.entity';
import { assertTargets, assertValidSecondsReadonly } from './settlement.domain';
import type { PutRuleBody } from './performance.dto';

@Injectable()
export class RuleService {
  constructor(
    @InjectRepository(PerformanceRuleEntity)
    private readonly rules: Repository<PerformanceRuleEntity>,
    private readonly events: EventBusService,
  ) {}

  /** 读取当月规则：GLOBAL 必有一条，USER 级可缺（此时回落 GLOBAL）。 */
  public async current(
    month: string,
    scopeType: string,
    scopeId: number,
  ): Promise<PerformanceRuleEntity> {
    const row = await this.rules.findOne({
      where: { month, scopeType: scopeType as never, scopeId },
      order: { version: 'DESC' },
    });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    return row;
  }

  public async list(month?: string): Promise<readonly PerformanceRuleEntity[]> {
    return this.rules.find({
      where: month === undefined ? {} : { month },
      order: { month: 'DESC', scopeType: 'ASC', version: 'DESC' },
      take: 200,
    });
  }

  /**
   * 写入规则。valid_seconds 永远从当前 GLOBAL 基线取，忽略客户端任何传值。
   * 月中修改默认次月 1 日生效；immediate_recalc 需 ADMIN 且填 change_reason。
   */
  public async upsert(
    body: PutRuleBody,
    operator: AuthenticatedUser,
  ): Promise<PerformanceRuleEntity> {
    assertTargets(body.monthlyTarget, body.dailyTarget, body.salaryAmount);
    if (body.scopeType === RULE_SCOPE.GLOBAL && body.scopeId !== 0) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    if (body.scopeType === RULE_SCOPE.USER && body.scopeId <= 0) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    if (body.immediateRecalc === true && (body.changeReason ?? '').trim().length === 0) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }

    const baseline = await this.rules.findOne({
      where: { month: body.month, scopeType: RULE_SCOPE.GLOBAL as never, scopeId: 0 },
      order: { version: 'DESC' },
    });
    // 第 2 层只读：即使客户端夹带 validSeconds，也被基线值强制覆盖。
    const validSeconds = assertValidSecondsReadonly(undefined, baseline?.validSeconds ?? 30);

    const existing = await this.rules.findOne({
      where: { month: body.month, scopeType: body.scopeType as never, scopeId: body.scopeId },
      order: { version: 'DESC' },
    });
    const isNewMonthUpdate = existing !== null && this.isMidMonth();
    const effectiveFrom = isNewMonthUpdate ? nextMonthFirstDay(body.month) : body.month + '-01';

    const entity = this.rules.create({
      month: body.month,
      scopeType: body.scopeType,
      scopeId: body.scopeId,
      salaryAmount: body.salaryAmount,
      dailyTarget: body.dailyTarget,
      monthlyTarget: body.monthlyTarget,
      validSeconds,
      validSecondsSource: 'L2_SNAPSHOT',
      validSecondsFrozenAt: baseline?.validSecondsFrozenAt ?? null,
      settleMode: SETTLE_MODE.LINEAR,
      effectiveFrom,
      immediateRecalc: body.immediateRecalc === true ? 1 : 0,
      changeReason: body.changeReason ?? null,
      version: existing === null ? 1 : existing.version + 1,
      createdBy: operator.id,
    });
    const saved = await this.rules.save(entity);

    const scope: EventScope =
      body.scopeType === RULE_SCOPE.USER
        ? { type: 'USER', id: body.scopeId }
        : { type: 'GLOBAL', id: 0 };
    await this.events.publish(
      EVENT_NAME.PERFORMANCE_RULE_CHANGED,
      scope,
      { ruleId: saved.id, month: saved.month, scopeType: saved.scopeType, scopeId: saved.scopeId },
      `rule:${saved.id}:v${saved.version}`,
      new Date().toISOString(),
    );
    return saved;
  }

  /** 月初冻结基线：由 J-01 在事务内调用，SET @km_rule_freeze=1 放行触发器。 */
  public async freezeBaseline(month: string, seconds: number): Promise<void> {
    const global = await this.rules.findOne({
      where: { month, scopeType: RULE_SCOPE.GLOBAL as never, scopeId: 0 },
      order: { version: 'DESC' },
    });
    if (global !== null) return; // 幂等：已冻结不再改
    const row = this.rules.create({
      month,
      scopeType: RULE_SCOPE.GLOBAL,
      scopeId: 0,
      salaryAmount: '10000.00',
      dailyTarget: 30,
      monthlyTarget: 660,
      validSeconds: seconds,
      validSecondsSource: 'L2_SNAPSHOT',
      validSecondsFrozenAt: new Date(),
      settleMode: SETTLE_MODE.LINEAR,
      effectiveFrom: `${month}-01`,
      immediateRecalc: 0,
      changeReason: 'monthly baseline freeze',
      version: 1,
      createdBy: null,
    });
    await this.rules.save(row);
  }

  private isMidMonth(): boolean {
    return new Date().getDate() !== 1;
  }
}

function nextMonthFirstDay(month: string): string {
  const [year, mm] = month.split('-').map(Number);
  const y = year ?? 2026;
  const m = mm ?? 1;
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}
