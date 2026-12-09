/**
 * tpl_template 实体。V1.0 五列 + V2.1.1 分层 20 列 + V2.1.2 移交 6 列，逐列对应迁移 SQL。
 * 读写一律按 id 定位；type 仅作分类维度；全局单一公共库（partition 仅 GLOBAL 启用）。
 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  VersionColumn,
} from 'typeorm';
import {
  TEMPLATE_SCOPE,
  TEMPLATE_PARTITION,
  TEMPLATE_STATUS,
  TRANSFER_STATUS,
  type TemplateScope,
  type TemplatePartition,
  type TemplateType,
  type TemplateStatus,
  type TransferStatus,
} from '@keimai/shared';

@Entity('tpl_template')
export class TemplateEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  // V1.0 五列：零改写
  @Column({ type: 'varchar', length: 24 }) @Index('idx_type_status_updated') type!: TemplateType;
  @Column({ type: 'text' }) content!: string;
  @Column({ type: 'bigint', name: 'updated_by' }) updatedBy!: number;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;

  // V2.1.1 分层列
  @Column({ type: 'varchar', length: 16, default: TEMPLATE_SCOPE.PRIVATE })
  @Index('idx_scope_partition_type')
  scope!: TemplateScope;
  @Column({ type: 'varchar', length: 16, default: TEMPLATE_PARTITION.GLOBAL, name: 'partition' })
  partitionKey!: TemplatePartition;
  @Column({ type: 'bigint', nullable: true, name: 'owner_id' })
  @Index('idx_owner_status')
  ownerId!: number | null;
  @Column({ type: 'varchar', length: 128, default: '' }) title!: string;
  @Column({ type: 'tinyint', default: 0, name: 'is_system_default' }) isSystemDefault!: number;
  @Column({ type: 'varchar', length: 16, default: TEMPLATE_STATUS.ENABLED })
  status!: TemplateStatus;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deleted_at' })
  @Index('idx_deleted_at')
  deletedAt!: Date | null;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'force_offline_reason' })
  forceOfflineReason!: string | null;
  @Column({ type: 'bigint', nullable: true, name: 'force_offline_by' }) forceOfflineBy!:
    number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'force_offline_at' })
  forceOfflineAt!: Date | null;
  @VersionColumn({ type: 'int', default: 0 }) version!: number;
  @Column({ type: 'bigint', nullable: true, name: 'created_by' }) createdBy!: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'created_at' })
  createdAt!: Date | null;
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'relation_reason_code' })
  relationReasonCode!: string | null;
  @Column({ type: 'json', nullable: true, name: 'relation_tag_ids' }) relationTagIds!:
    number[] | null;
  @Column({ type: 'varchar', length: 20, default: TRANSFER_STATUS.NONE, name: 'transfer_status' })
  @Index('idx_transfer_batch')
  transferStatus!: TransferStatus;
  @Column({ type: 'bigint', nullable: true, name: 'transferred_from' }) transferredFrom!:
    number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'transferred_at' })
  transferredAt!: Date | null;
  @Column({ type: 'bigint', nullable: true, name: 'assigned_by' }) assignedBy!: number | null;
  @Column({
    type: 'varchar',
    length: 16,
    name: 'partition_key',
    insert: false,
    update: false,
    select: false,
  })
  partitionKeyMirror!: string | null;
  @Column({
    type: 'varchar',
    length: 40,
    name: 'sys_default_guard',
    insert: false,
    update: false,
    select: false,
  })
  sysDefaultGuard!: string | null;

  // V2.1.2 移交留痕
  @Column({ type: 'bigint', nullable: true, name: 'origin_owner_id' }) originOwnerId!:
    number | null;
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'assignee_role' }) assigneeRole!:
    string | null;
  @Column({ type: 'char', length: 64, nullable: true, name: 'confirm_token_digest' })
  confirmTokenDigest!: string | null;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'transfer_reason' })
  transferReason!: string | null;
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'transfer_batch_no' })
  transferBatchNo!: string | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'assigned_at' })
  assignedAt!: Date | null;
}
