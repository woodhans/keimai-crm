/**
 * 阈值领域实体。列集合逐字取自 V2.1__create_increment_tables.sql 的
 * threshold_config / threshold_change_log，零臆造、零物理外键。
 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  THRESHOLD_CONFIG_STATUS,
  THRESHOLD_LEVEL,
  THRESHOLD_SCOPE,
  type ThresholdConfigStatus,
  type ThresholdLevel,
  type ThresholdScope,
} from '@keimai/shared';

@Entity('threshold_config')
export class ThresholdConfigEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  @Column({ type: 'varchar', length: 16, name: 'scope_type' })
  @Index('uk_scope')
  scopeType!: ThresholdScope;

  @Column({ type: 'bigint', default: 0, name: 'scope_id' })
  @Index('uk_scope')
  scopeId!: number;

  @Column({ type: 'int', name: 'threshold_sec' }) thresholdSec!: number;

  @Column({ type: 'varchar', length: 4, name: 'level_code' })
  @Index('idx_level_status')
  levelCode!: ThresholdLevel;

  @Column({ type: 'varchar', length: 16, default: THRESHOLD_CONFIG_STATUS.ENABLED })
  @Index('idx_level_status')
  status!: ThresholdConfigStatus;

  @Column({ type: 'datetime', precision: 3, name: 'effective_from' })
  @Index('idx_effective')
  effectiveFrom!: Date;

  @Column({ type: 'bigint', name: 'set_by' }) setBy!: number;

  @Column({ type: 'varchar', length: 16, name: 'set_by_role' }) setByRole!: string;

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'change_reason' })
  changeReason!: string | null;

  @Column({ type: 'int', default: 1 }) version!: number;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}

@Entity('threshold_change_log')
export class ThresholdChangeLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  @Column({ type: 'bigint', name: 'config_id' }) @Index('uk_change') configId!: number;
  @Column({ type: 'varchar', length: 16, name: 'scope_type' }) scopeType!: ThresholdScope;
  @Column({ type: 'bigint', default: 0, name: 'scope_id' }) scopeId!: number;
  @Column({ type: 'varchar', length: 16 }) @Index('uk_change') action!: string;
  @Column({ type: 'int', nullable: true, name: 'before_value' }) beforeValue!: number | null;
  @Column({ type: 'int', name: 'after_value' }) afterValue!: number;
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'before_status' })
  beforeStatus!: string | null;
  @Column({ type: 'varchar', length: 16, name: 'after_status' }) afterStatus!: string;
  @Column({ type: 'datetime', precision: 3, name: 'effective_from' })
  @Index('uk_change')
  effectiveFrom!: Date;
  @Column({ type: 'bigint', name: 'operator_id' }) @Index('uk_change') operatorId!: number;
  @Column({ type: 'varchar', length: 16, name: 'operator_role' }) operatorRole!: string;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'change_reason' })
  changeReason!: string | null;
  @Column({ type: 'varchar', length: 45, nullable: true, name: 'source_ip' })
  sourceIp!: string | null;
  @Column({ type: 'varchar', length: 256, nullable: true, name: 'device_info' })
  deviceInfo!: string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}

/** L1 是代码常量，effectiveFrom 用一个稳定的哨兵值表示"出厂生效"。 */
export const L1_EFFECTIVE_FROM = '1970-01-01T00:00:00.000Z' as const;

/** 把 scope 映射为 level（L1 不入库，故只有 L2 / L3）。 */
export function levelForScope(scopeType: ThresholdScope): ThresholdLevel {
  return scopeType === THRESHOLD_SCOPE.GLOBAL ? THRESHOLD_LEVEL.L2 : THRESHOLD_LEVEL.L3;
}
