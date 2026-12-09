/** tag_dictionary 实体。逻辑删除、无物理删除；uk_name_alive(tag_name, is_deleted)。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { VALUE_TYPE, type ValueType } from '@keimai/shared';

@Entity('tag_dictionary')
export class TagDictionaryEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'varchar', length: 64, name: 'tag_name' })
  @Index('uk_name_alive')
  tagName!: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) category!: string | null;
  @Column({ type: 'varchar', length: 16, default: VALUE_TYPE.NONE, name: 'value_type' })
  valueType!: ValueType;
  @Column({ type: 'tinyint', default: 0, name: 'value_required' }) valueRequired!: number;
  @Column({ type: 'tinyint', default: 1 }) @Index('idx_enabled') enabled!: number;
  @Column({ type: 'tinyint', default: 0, name: 'is_deleted' }) isDeleted!: number;
  @Column({ type: 'int', default: 0, name: 'use_count' }) useCount!: number;
  @Column({ type: 'bigint', name: 'created_by' }) createdBy!: number;
  @Column({ type: 'bigint', nullable: true, name: 'deleted_by' }) deletedBy!: number | null;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'delete_reason' }) deleteReason!:
    string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deleted_at' })
  deletedAt!: Date | null;
}
