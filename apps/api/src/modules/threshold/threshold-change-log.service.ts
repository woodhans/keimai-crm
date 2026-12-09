/**
 * 阈值变更审计：每次 CREATE / UPDATE / DISABLE 都在同一事务内写一行
 * threshold_change_log（不可删），同时把来源 IP / 设备留痕。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  THRESHOLD_CHANGE_ACTION,
  THRESHOLD_CONFIG_STATUS,
  type ThresholdChangeAction,
  type ThresholdScope,
} from '@keimai/shared';
import { ThresholdChangeLogEntity } from './threshold.entity';
import type { ChangeLogQuery } from './threshold.dto';

export interface RecordThresholdChangeInput {
  readonly configId: number;
  readonly scopeType: ThresholdScope;
  readonly scopeId: number;
  readonly action: ThresholdChangeAction;
  readonly beforeValue: number | null;
  readonly afterValue: number;
  readonly beforeStatus: string | null;
  readonly afterStatus: string;
  readonly effectiveFrom: Date;
  readonly operatorId: number;
  readonly operatorRole: string;
  readonly changeReason: string | null;
  readonly sourceIp?: string | null;
  readonly deviceInfo?: string | null;
}

@Injectable()
export class ThresholdChangeLogService {
  constructor(
    @InjectRepository(ThresholdChangeLogEntity)
    private readonly logs: Repository<ThresholdChangeLogEntity>,
  ) {}

  /** 由调用方事务的 EntityManager 写入，保证配置与审计同生共死。 */
  public async record(
    input: RecordThresholdChangeInput,
    manager?: Repository<ThresholdChangeLogEntity>,
  ): Promise<ThresholdChangeLogEntity> {
    const repo = manager ?? this.logs;
    const entity = repo.create({
      configId: input.configId,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      action: input.action,
      beforeValue: input.beforeValue,
      afterValue: input.afterValue,
      beforeStatus: input.beforeStatus,
      afterStatus: input.afterStatus,
      effectiveFrom: input.effectiveFrom,
      operatorId: input.operatorId,
      operatorRole: input.operatorRole,
      changeReason: input.changeReason,
      sourceIp: input.sourceIp ?? null,
      deviceInfo: input.deviceInfo ?? null,
    });
    return repo.save(entity);
  }

  /** 写一行 DISABLE 审计（配置状态置 DISABLED 后调用）。 */
  public async recordDisable(input: {
    readonly configId: number;
    readonly scopeType: ThresholdScope;
    readonly scopeId: number;
    readonly beforeValue: number;
    readonly operatorId: number;
    readonly operatorRole: string;
    readonly changeReason: string | null;
  }): Promise<ThresholdChangeLogEntity> {
    return this.record({
      ...input,
      action: THRESHOLD_CHANGE_ACTION.DISABLE,
      beforeStatus: THRESHOLD_CONFIG_STATUS.ENABLED,
      afterStatus: THRESHOLD_CONFIG_STATUS.DISABLED,
      afterValue: input.beforeValue,
      effectiveFrom: new Date(),
    });
  }

  /** 审计查询：按 scope / 操作人过滤，最多 200 行，按生效时间倒序。 */
  public async list(query: ChangeLogQuery): Promise<readonly ThresholdChangeLogEntity[]> {
    const qb = this.logs.createQueryBuilder('l');
    if (query.scopeType !== undefined) {
      qb.andWhere('l.scope_type = :scopeType', { scopeType: query.scopeType });
    }
    if (query.scopeId !== undefined) {
      qb.andWhere('l.scope_id = :scopeId', { scopeId: query.scopeId });
    }
    if (query.operatorId !== undefined) {
      qb.andWhere('l.operator_id = :operatorId', { operatorId: query.operatorId });
    }
    return qb
      .orderBy('l.effective_from', 'DESC')
      .take(Math.min(query.limit ?? 200, 200))
      .getMany();
  }
}
