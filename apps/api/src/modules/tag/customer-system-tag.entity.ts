/** customer_system_tag 实体。由回流/回收/停用自动生成，结构级只读（无写接口）。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import {
  SYSTEM_TAG_FOLLOW_UP,
  type SystemTagCode,
  type SystemTagFollowUp,
  type SystemTagSourceType,
} from '@keimai/shared';

@Entity('customer_system_tag')
export class CustomerSystemTagEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) @Index('idx_customer_time') customerId!: number;
  @Column({ type: 'varchar', length: 32, name: 'tag_code' })
  @Index('uk_source')
  tagCode!: SystemTagCode;
  @Column({ type: 'varchar', length: 256 }) content!: string;
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'reason_code' })
  @Index('idx_reason')
  reasonCode!: string | null;
  @Column({ type: 'varchar', length: 20, name: 'source_type' }) sourceType!: SystemTagSourceType;
  @Column({ type: 'bigint', nullable: true, name: 'source_id' }) sourceId!: number | null;
  @Column({ type: 'bigint', nullable: true, name: 'source_call_session_id' }) sourceCallSessionId!:
    number | null;
  @Column({ type: 'bigint', nullable: true, name: 'source_sales_id' }) sourceSalesId!:
    number | null;
  @Column({
    type: 'varchar',
    length: 16,
    default: SYSTEM_TAG_FOLLOW_UP.PENDING,
    name: 'follow_up_status',
  })
  followUpStatus!: SystemTagFollowUp;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'followed_at' })
  followedAt!: Date | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
