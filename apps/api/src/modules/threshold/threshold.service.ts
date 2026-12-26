/**
 * 阈值服务：L3（客户级）> L2（全局级）> L1（出厂 30s）；提交即生效、历史零回溯。
 * 纯函数 resolveEffective 供单测直接验证三级优先级，不依赖 Nest / DB。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ERROR_CODE,
  GLOBAL_SCOPE_ID,
  L1_FACTORY_DEFAULT_SEC,
  PERMISSION,
  ROLE,
  THRESHOLD_CHANGE_ACTION,
  THRESHOLD_CONFIG_STATUS,
  THRESHOLD_LEVEL,
  THRESHOLD_PRIORITY,
  THRESHOLD_SCOPE,
  roleAllows,
  type EffectiveThresholdResponse,
  type Role,
  type ThresholdLevel,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CustomerEntity } from '../customer/customer.entity';
import { L1_EFFECTIVE_FROM, levelForScope, ThresholdConfigEntity } from './threshold.entity';
import { ThresholdChangeLogService } from './threshold-change-log.service';
import type { ChangeLogQuery, UpsertThresholdInput } from './threshold.dto';

export interface EffectiveCandidate {
  readonly sec: number;
  readonly level: ThresholdLevel;
  readonly configId: number | null;
  readonly effectiveFrom: string;
}

/**
 * 三级求值的唯一纯函数实现。
 * candidates 只包含已启用的配置行；缺失的级别自动跳过到下一级。
 */
export function resolveEffective(
  candidates: Readonly<Record<string, EffectiveCandidate | undefined>>,
  customerId?: number,
): EffectiveCandidate {
  for (const level of THRESHOLD_PRIORITY) {
    const key = level === THRESHOLD_LEVEL.L3 ? `C:${customerId ?? 0}` : level;
    const hit = candidates[key];
    if (hit !== undefined && hit.level === level) return hit;
  }
  return {
    sec: L1_FACTORY_DEFAULT_SEC,
    level: THRESHOLD_LEVEL.L1,
    configId: null,
    effectiveFrom: L1_EFFECTIVE_FROM,
  };
}

@Injectable()
export class ThresholdService {
  constructor(
    @InjectRepository(ThresholdConfigEntity)
    private readonly configs: Repository<ThresholdConfigEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    private readonly changeLogService: ThresholdChangeLogService,
  ) {}

  /** 返回当前生效阈值；L1 不出库。 */
  public async effective(customerId?: number): Promise<EffectiveThresholdResponse> {
    const all = await this.configs.find({
      where: { status: THRESHOLD_CONFIG_STATUS.ENABLED },
    });
    const candidates: Record<string, EffectiveCandidate> = {};
    for (const row of all) {
      const key = row.scopeType === THRESHOLD_SCOPE.CUSTOMER ? `C:${row.scopeId}` : row.levelCode;
      candidates[key] = {
        sec: row.thresholdSec,
        level: row.levelCode,
        configId: row.id,
        effectiveFrom: row.effectiveFrom.toISOString(),
      };
    }
    const resolved = resolveEffective(candidates, customerId);
    return { ...resolved, readOnlyCache: true };
  }

  /** L2 / L3 统一写入：新建或覆盖式更新，均写审计。 */
  public async upsert(
    input: UpsertThresholdInput,
    operator: AuthenticatedUser,
  ): Promise<ThresholdConfigEntity> {
    this.assertCanWrite(operator.role, input.scopeType);
    if (input.scopeType === THRESHOLD_SCOPE.CUSTOMER) {
      await this.assertCustomerInScope(input.scopeId, operator);
    }

    const now = new Date();
    const existing = await this.configs.findOne({
      where: { scopeType: input.scopeType, scopeId: input.scopeId },
    });
    const level = levelForScope(input.scopeType);

    if (existing === null) {
      const created = this.configs.create({
        scopeType: input.scopeType,
        scopeId: input.scopeId,
        thresholdSec: input.thresholdSec,
        levelCode: level,
        status: THRESHOLD_CONFIG_STATUS.ENABLED,
        effectiveFrom: now,
        setBy: operator.id,
        setByRole: operator.role,
        changeReason: input.changeReason ?? null,
        version: 1,
      });
      const saved = await this.configs.save(created);
      await this.changeLogService.record({
        configId: saved.id,
        scopeType: saved.scopeType,
        scopeId: saved.scopeId,
        action: THRESHOLD_CHANGE_ACTION.CREATE,
        beforeValue: null,
        afterValue: saved.thresholdSec,
        beforeStatus: null,
        afterStatus: saved.status,
        effectiveFrom: now,
        operatorId: operator.id,
        operatorRole: operator.role,
        changeReason: saved.changeReason,
      });
      return saved;
    }

    if (existing.version !== input.version) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    const before = {
      value: existing.thresholdSec,
      status: existing.status,
    };
    existing.thresholdSec = input.thresholdSec;
    existing.status = THRESHOLD_CONFIG_STATUS.ENABLED;
    existing.effectiveFrom = now;
    existing.setBy = operator.id;
    existing.setByRole = operator.role;
    existing.changeReason = input.changeReason ?? null;
    existing.version = existing.version + 1;
    const saved = await this.configs.save(existing);
    await this.changeLogService.record({
      configId: saved.id,
      scopeType: saved.scopeType,
      scopeId: saved.scopeId,
      action: THRESHOLD_CHANGE_ACTION.UPDATE,
      beforeValue: before.value,
      afterValue: saved.thresholdSec,
      beforeStatus: before.status,
      afterStatus: saved.status,
      effectiveFrom: now,
      operatorId: operator.id,
      operatorRole: operator.role,
      changeReason: saved.changeReason,
    });
    return saved;
  }

  /** 禁用（不物理删除）：停用后自动回落到下一级。 */
  public async disable(
    customerId: number,
    operator: AuthenticatedUser,
  ): Promise<ThresholdConfigEntity> {
    this.assertCanWrite(operator.role, THRESHOLD_SCOPE.CUSTOMER);
    await this.assertCustomerInScope(customerId, operator);
    const row = await this.configs.findOne({
      where: { scopeType: THRESHOLD_SCOPE.CUSTOMER, scopeId: customerId },
    });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    row.status = THRESHOLD_CONFIG_STATUS.DISABLED;
    row.effectiveFrom = new Date();
    row.version = row.version + 1;
    const saved = await this.configs.save(row);
    await this.changeLogService.recordDisable({
      configId: saved.id,
      scopeType: saved.scopeType,
      scopeId: saved.scopeId,
      beforeValue: saved.thresholdSec,
      operatorId: operator.id,
      operatorRole: operator.role,
      changeReason: null,
    });
    return saved;
  }

  /** 审计列表：仅 ADMIN 可读。 */
  public async changeLogs(
    query: ChangeLogQuery,
    operator: AuthenticatedUser,
  ): Promise<readonly unknown[]> {
    if (!roleAllows(operator.role, ROLE.ADMIN)) {
      throw new BizException(ERROR_CODE.FORBIDDEN);
    }
    return this.changeLogService.list(query);
  }

  /** L2 仅 ADMIN；L3 ADMIN 或 SUPERVISOR（受所辖范围限制）。 */
  private assertCanWrite(role: Role, scopeType: string): void {
    if (scopeType === THRESHOLD_SCOPE.GLOBAL) {
      if (role !== ROLE.ADMIN) throw new BizException(ERROR_CODE.FORBIDDEN);
      return;
    }
    if (role !== ROLE.ADMIN && role !== ROLE.SUPERVISOR) {
      throw new BizException(ERROR_CODE.FORBIDDEN);
    }
  }

  /** L3 目标客户必须存在且在操作人所辖范围内。 */
  private async assertCustomerInScope(
    customerId: number,
    operator: AuthenticatedUser,
  ): Promise<void> {
    if (operator.role === ROLE.ADMIN) {
      const exists = await this.customers.count({ where: { id: customerId } });
      if (exists === 0) throw new BizException(ERROR_CODE.NOT_FOUND);
      return;
    }
    const own = await this.customers
      .createQueryBuilder('c')
      .where('c.id = :customerId', { customerId })
      .andWhere('c.owner_id IN (SELECT id FROM sys_user WHERE supervisor_id = :me)', {
        me: operator.id,
      })
      .getCount();
    if (own === 0) throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
  }

  /** 供 callToken 签发使用：直接取当前生效配置。 */
  public async effectiveForToken(
    customerId: number | null,
  ): Promise<EffectiveThresholdResponse> {
    return this.effective(customerId ?? undefined);
  }
}

/** GLOBAL 行的 scope_id 恒为 0，供控制器组装输入。 */
export const GLOBAL_THRESHOLD_SCOPE_ID = GLOBAL_SCOPE_ID;
/** 审计读取权限点（供控制器元数据引用，避免魔法字符串）。 */
export const THRESHOLD_AUDIT_PERMISSION = PERMISSION.THRESHOLD_AUDIT_READ;
