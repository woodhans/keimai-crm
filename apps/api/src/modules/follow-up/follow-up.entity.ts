/** follow_up 实体。uk_call(call_session_id) 一通有效通话仅一条，天然幂等。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { INTENTION, type Intention } from '@keimai/shared';

@Entity('follow_up')
export class FollowUpEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) @Index('idx_customer_time') customerId!: number;
  @Column({ type: 'bigint', name: 'call_session_id' }) @Index('uk_call') callSessionId!: number;
  @Column({ type: 'bigint', name: 'sales_id' }) @Index('idx_sales_date') salesId!: number;
  @Column({ type: 'varchar', length: 2048 }) summary!: string;
  @Column({ type: 'varchar', length: 12, default: INTENTION.NONE }) intention!: Intention;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'next_follow_at' })
  @Index('idx_next')
  nextFollowAt!: Date | null;
  @Column({ type: 'int', default: 0, name: 'biz_tag_count' }) bizTagCount!: number;
  @Column({ type: 'tinyint', default: 0, name: 'is_supplemented' }) isSupplemented!: number;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'supplemented_at' })
  supplementedAt!: Date | null;
  @Column({ type: 'bigint', name: 'created_by' }) createdBy!: number;
  @Column({ type: 'bigint', nullable: true, name: 'updated_by' }) updatedBy!: number | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}
