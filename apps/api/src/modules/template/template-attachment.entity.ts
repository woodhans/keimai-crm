/** tpl_attachment 实体（21 列）。object_key / 二进制永不返前端，只经签名 URL。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ATTACHMENT_STATUS, type AttachmentCategory } from '@keimai/shared';

@Entity('tpl_attachment')
export class TemplateAttachmentEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'template_id' })
  @Index('idx_template_status')
  templateId!: number;
  @Column({ type: 'varchar', length: 255, name: 'file_name' }) fileName!: string;
  @Column({ type: 'varchar', length: 16, name: 'file_ext' }) fileExt!: string;
  @Column({ type: 'varchar', length: 128, name: 'mime_type' }) mimeType!: string;
  @Column({ type: 'bigint', name: 'file_size' }) fileSize!: number;
  @Column({ type: 'varchar', length: 16 }) category!: AttachmentCategory;
  @Column({ type: 'char', length: 16, name: 'magic_number' }) magicNumber!: string;
  @Column({ type: 'tinyint', default: 0, name: 'magic_number_verified' })
  @Index('idx_magic')
  magicNumberVerified!: number;
  @Column({ type: 'datetime', precision: 3, name: 'magic_checked_at' }) magicCheckedAt!: Date;
  @Column({ type: 'char', length: 64 }) checksum!: string;
  @Column({ type: 'varchar', length: 64, default: 'keimai-template', name: 'minio_bucket' })
  minioBucket!: string;
  @Column({ type: 'varchar', length: 512, name: 'object_key' })
  @Index('uk_object')
  objectKey!: string;
  @Column({ type: 'varchar', length: 16, name: 'scope_snapshot' }) scopeSnapshot!: string;
  @Column({ type: 'bigint', nullable: true, name: 'owner_snapshot' }) ownerSnapshot!: number | null;
  @Column({ type: 'varchar', length: 16, default: ATTACHMENT_STATUS.ACTIVE }) status!: string;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deleted_at' })
  @Index('idx_cleanup')
  deletedAt!: Date | null;
  @Column({ type: 'bigint', name: 'uploaded_by' }) @Index('idx_uploader') uploadedBy!: number;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}
