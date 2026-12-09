/** pool_cooldown 实体。冷却仅来源业务员一条唯一键 (customer_id, sales_id, return_id)。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('pool_cooldown')
export class PoolCooldownEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) customerId!: number;
  @Column({ type: 'bigint', name: 'sales_id' }) salesId!: number;
  @Column({ type: 'bigint', name: 'return_id' }) returnId!: number;
  @Column({ type: 'datetime', precision: 3, name: 'cooldown_from' }) cooldownFrom!: Date;
  @Column({ type: 'datetime', precision: 3, name: 'cooldown_until' })
  @Index('idx_expire')
  cooldownUntil!: Date;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
