/** pool_return_record 实体（18 列，逐列对应 V2.1__create_increment_tables.sql）。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('pool_return_record')
export class PoolReturnRecordEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) customerId!: number;
  @Column({ type: 'int', name: 'pool_return_seq' }) @Index('uk_seq') poolReturnSeq!: number;
  @Column({ type: 'datetime', precision: 3, name: 'returned_at' }) returnedAt!: Date;
  @Column({ type: 'varchar', length: 32, name: 'return_reason_code' }) returnReasonCode!: string;
  @Column({ type: 'varchar', length: 64, name: 'return_reason_name' }) returnReasonName!: string;
  @Column({ type: 'bigint', name: 'return_from_sales_id' }) returnFromSalesId!: number;
  @Column({ type: 'varchar', length: 64, name: 'return_from_sales_name' })
  returnFromSalesName!: string;
  @Column({ type: 'varchar', length: 24, default: 'INSTANT', name: 'trigger_type' })
  @Index('idx_customer_time')
  triggerType!: string;
  @Column({ type: 'int', default: 0, name: 'invalid_touch_count' }) invalidTouchCount!: number;
  @Column({ type: 'bigint', name: 'system_tag_id' }) systemTagId!: number;
  @Column({ type: 'varchar', length: 256, name: 'system_tag_content' }) systemTagContent!: string;
  @Column({ type: 'char', length: 7, name: 'belong_month' })
  @Index('idx_month')
  belongMonth!: string;
  @Column({ type: 'int', default: 0, name: 'month_return_count' }) monthReturnCount!: number;
  @Column({ type: 'tinyint', default: 0, name: 'is_over_limit' }) isOverLimit!: number;
  @Column({ type: 'bigint', nullable: true, name: 'manual_ticket_id' }) manualTicketId!:
    number | null;
  @Column({ type: 'bigint', name: 'before_owner_id' }) beforeOwnerId!: number;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
