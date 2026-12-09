/** customer_biz_tag 实体。移除是逻辑留痕（status=REMOVED），禁止物理删除。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { BIZ_TAG_STATUS, type BizTagStatus } from '@keimai/shared';

@Entity('customer_biz_tag')
export class CustomerBizTagEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) @Index('uk_instance') customerId!: number;
  @Column({ type: 'bigint', name: 'tag_id' }) tagId!: number;
  @Column({ type: 'varchar', length: 256, nullable: true, name: 'tag_value' }) tagValue!:
    string | null;
  @Column({ type: 'bigint', nullable: true, name: 'source_follow_up_id' }) sourceFollowUpId!:
    number | null;
  @Column({ type: 'bigint', nullable: true, name: 'source_call_session_id' }) sourceCallSessionId!:
    number | null;
  @Column({ type: 'varchar', length: 16, default: BIZ_TAG_STATUS.ACTIVE }) status!: BizTagStatus;
  @Column({ type: 'bigint', name: 'created_by' }) createdBy!: number;
  @Column({ type: 'bigint', nullable: true, name: 'removed_by' }) removedBy!: number | null;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'remove_reason' }) removeReason!:
    string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'removed_at' })
  removedAt!: Date | null;
}
