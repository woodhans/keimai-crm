/** 绩效实体；列集合逐字取自 V2.1__create_increment_tables.sql 与 V2.1.2__perf_user_scope.sql。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  RULE_SCOPE,
  SETTLE_MODE,
  SETTLE_STATUS,
  type RuleScope,
  type SettleMode,
  type SettleStatus,
} from '@keimai/shared';

@Entity('performance_rule')
export class PerformanceRuleEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'char', length: 7 }) @Index('uk_scope_version') month!: string;
  @Column({ type: 'varchar', length: 16, default: RULE_SCOPE.GLOBAL, name: 'scope_type' })
  @Index('uk_scope_version')
  scopeType!: RuleScope;

  @Column({ type: 'bigint', default: 0, name: 'scope_id' })
  @Index('uk_scope_version')
  scopeId!: number;
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'salary_amount' })
  salaryAmount!: string;
  @Column({ type: 'int', nullable: true, name: 'daily_target' }) dailyTarget!: number | null;
  @Column({ type: 'int', nullable: true, name: 'monthly_target' }) monthlyTarget!: number | null;
  @Column({ type: 'int', name: 'valid_seconds' }) validSeconds!: number;
  @Column({ type: 'varchar', length: 24, name: 'valid_seconds_source' })
  validSecondsSource!: string;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'valid_seconds_frozen_at' })
  validSecondsFrozenAt!: Date | null;
  @Column({ type: 'varchar', length: 16, default: SETTLE_MODE.LINEAR, name: 'settle_mode' })
  settleMode!: SettleMode;
  @Column({ type: 'date', name: 'effective_from' }) @Index('idx_effective') effectiveFrom!: string;
  @Column({ type: 'tinyint', default: 0, name: 'immediate_recalc' }) immediateRecalc!: number;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'change_reason' })
  changeReason!: string | null;
  @Column({ type: 'int', default: 1 }) @Index('uk_scope_version') version!: number;
  @Column({ type: 'bigint', nullable: true, name: 'created_by' }) createdBy!: number | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}

@Entity('performance_result')
export class PerformanceResultEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'char', length: 7 }) @Index('uk_month_sales_version') month!: string;
  @Column({ type: 'bigint', name: 'sales_id' }) @Index('uk_month_sales_version') salesId!: number;
  @Column({ type: 'int', default: 1 }) @Index('uk_month_sales_version') version!: number;
  @Column({ type: 'tinyint', default: 1, name: 'is_current' })
  @Index('uk_current')
  isCurrent!: number;
  @Column({ type: 'int', default: 0, name: 'valid_calls' }) validCalls!: number;
  @Column({ type: 'int', default: 660, name: 'monthly_target' }) monthlyTarget!: number;
  @Column({ type: 'decimal', precision: 20, scale: 10, name: 'completion_rate' })
  completionRate!: string;
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'payable_amount' })
  payableAmount!: string;
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'salary_amount' })
  salaryAmount!: string;
  @Column({ type: 'json', name: 'rule_snapshot' }) ruleSnapshot!: Record<string, unknown>;
  @Column({ type: 'json', nullable: true, name: 'calc_detail' })
  calcDetail!: Record<string, unknown> | null;
  @Column({ type: 'varchar', length: 16, default: SETTLE_STATUS.DRAFT })
  @Index('idx_status')
  status!: SettleStatus;

  @Column({ type: 'tinyint', default: 0, name: 'resign_pending' }) resignPending!: number;
  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'adjustment_note' })
  adjustmentNote!: string | null;
  @Column({ type: 'bigint', nullable: true, name: 'prev_version_id' }) prevVersionId!:
    number | null;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'recalc_reason' })
  recalcReason!: string | null;
  @Column({ type: 'bigint', nullable: true, name: 'confirmed_by' }) confirmedBy!: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'confirmed_at' })
  confirmedAt!: Date | null;
  @Column({ type: 'bigint', nullable: true, name: 'paid_by' }) paidBy!: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'paid_at' }) paidAt!: Date | null;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'voucher_no' }) voucherNo!:
    string | null;

  // V2.1.2 增列（ADD COLUMN ... DEFAULT，零回填风险）。
  @Column({ type: 'varchar', length: 16, default: RULE_SCOPE.GLOBAL, name: 'rule_scope_snapshot' })
  ruleScopeSnapshot!: RuleScope;
  @Column({ type: 'int', default: 660, name: 'monthly_target_used' }) monthlyTargetUsed!: number;
  @Column({ type: 'int', default: 30, name: 'daily_target_snapshot' }) dailyTargetSnapshot!: number;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}

@Entity('performance_recalc_log')
export class PerformanceRecalcLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'result_id' }) @Index('idx_result') resultId!: number;
  @Column({ type: 'char', length: 7 }) @Index('idx_month') month!: string;
  @Column({ type: 'bigint', name: 'sales_id' }) salesId!: number;
  @Column({ type: 'varchar', length: 24, name: 'trigger_type' }) triggerType!: string;
  @Column({ type: 'json', name: 'before_snapshot' }) beforeSnapshot!: Record<string, unknown>;
  @Column({ type: 'json', name: 'after_snapshot' }) afterSnapshot!: Record<string, unknown>;
  @Column({ type: 'varchar', length: 512 }) reason!: string;
  @Column({ type: 'bigint', name: 'operator_id' }) operatorId!: number;
  @Column({ type: 'varchar', length: 16, name: 'operator_role' }) operatorRole!: string;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}

@Entity('performance_adjustment')
export class PerformanceAdjustmentEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'source_call_session_id' })
  @Index('uk_source')
  sourceCallSessionId!: number;

  @Column({ type: 'char', length: 7, name: 'source_month' }) sourceMonth!: string;
  @Column({ type: 'char', length: 7, name: 'target_month' })
  @Index('idx_target')
  targetMonth!: string;
  @Column({ type: 'bigint', name: 'sales_id' }) salesId!: number;
  @Column({ type: 'varchar', length: 24, name: 'adjustment_type' }) adjustmentType!: string;
  @Column({ type: 'varchar', length: 512 }) description!: string;
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0, name: 'amount_impact' })
  amountImpact!: string;
  @Column({ type: 'bigint', nullable: true, name: 'target_result_id' }) targetResultId!:
    number | null;
  @Column({ type: 'varchar', length: 16, default: 'PENDING' }) status!: string;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}
