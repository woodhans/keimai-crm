/** tpl_change_log 实体。所有写操作双写留痕（本表 + sys_operation_log）。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('tpl_change_log')
export class TemplateChangeLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'template_id' }) @Index('idx_template_time') templateId!: number;
  @Column({ type: 'varchar', length: 24 }) action!: string;
  @Column({ type: 'json', nullable: true, name: 'before_snapshot' }) beforeSnapshot!: Record<
    string,
    unknown
  > | null;
  @Column({ type: 'json', name: 'after_snapshot' }) afterSnapshot!: Record<string, unknown>;
  @Column({ type: 'json', nullable: true }) diff!: Record<string, unknown> | null;
  @Column({ type: 'bigint', name: 'operator_id' }) @Index('idx_operator') operatorId!: number;
  @Column({ type: 'varchar', length: 16, name: 'operator_role' }) operatorRole!: string;
  @Column({ type: 'varchar', length: 512, nullable: true, name: 'change_reason' }) changeReason!:
    string | null;
  @Column({ type: 'varchar', length: 45, nullable: true, name: 'source_ip' }) sourceIp!:
    string | null;
  @Column({ type: 'varchar', length: 256, nullable: true, name: 'device_info' }) deviceInfo!:
    string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
