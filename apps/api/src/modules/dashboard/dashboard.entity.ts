/** 看板日固化实体；列集合逐字取自 dashboard_daily_snapshot（m01~m11 共 14 列）。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('dashboard_daily_snapshot')
export class DashboardDailySnapshotEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'date', name: 'stat_date' }) @Index('uk_date_scope') statDate!: string;
  @Column({ type: 'varchar', length: 16, name: 'scope_type' })
  @Index('uk_date_scope')
  scopeType!: string;
  @Column({ type: 'bigint', default: 0, name: 'scope_id' })
  @Index('uk_date_scope')
  scopeId!: number;

  @Column({ type: 'int', default: 0, name: 'm01_new_customers' }) m01NewCustomers!: number;
  @Column({ type: 'int', default: 0, name: 'm02_valid_calls' }) m02ValidCalls!: number;
  @Column({ type: 'int', default: 0, name: 'm03_total_calls' }) m03TotalCalls!: number;
  @Column({ type: 'decimal', precision: 6, scale: 3, default: 0, name: 'm04_connect_rate' })
  m04ConnectRate!: string;
  @Column({ type: 'int', default: 0, name: 'm05_returned_customers' })
  m05ReturnedCustomers!: number;
  @Column({ type: 'int', default: 0, name: 'm06_biz_tag_new' }) m06BizTagNew!: number;
  @Column({ type: 'json', nullable: true, name: 'm07_sales_ranking' })
  m07SalesRanking!: unknown[] | null;
  @Column({ type: 'json', nullable: true, name: 'm08_perf_progress' })
  m08PerfProgress!: unknown[] | null;
  @Column({ type: 'int', default: 0, name: 'm09_pool_total' }) m09PoolTotal!: number;
  @Column({ type: 'int', default: 0, name: 'm09_pool_returned' }) m09PoolReturned!: number;
  @Column({ type: 'int', default: 0, name: 'm09_pool_never_assigned' })
  m09PoolNeverAssigned!: number;
  @Column({ type: 'int', default: 0, name: 'm10_wechat_passed' }) m10WechatPassed!: number;
  @Column({ type: 'decimal', precision: 6, scale: 3, default: 0, name: 'm11_follow_up_rate' })
  m11FollowUpRate!: string;
  @Column({ type: 'int', default: 0, name: 'm11_pending_supplement' })
  m11PendingSupplement!: number;

  @Column({ type: 'json', nullable: true }) detail!: Record<string, unknown> | null;
  @Column({ type: 'datetime', precision: 3, name: 'snapshot_at' }) snapshotAt!: Date;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
