/** sys_operation_log 实体。所有写操作留痕；明文手机号查看必须记一条。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('sys_operation_log')
export class OperationLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number;

  @Column({ type: 'bigint', nullable: true, name: 'user_id' })
  userId!: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  action!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  target!: string | null;

  @Column({ type: 'json', nullable: true })
  detail!: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 45, nullable: true })
  ip!: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date;

  /** V2.1 增量两列。 */
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'biz_type' })
  @Index('idx_biz')
  bizType!: string | null;

  @Column({ type: 'bigint', nullable: true, name: 'biz_id' })
  bizId!: number | null;
}
