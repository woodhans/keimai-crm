/** customer_invalid_touch 实体。uk_call(call_session_id) 一通通话一条留痕。 */

import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('customer_invalid_touch')
export class CustomerInvalidTouchEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;
  @Column({ type: 'bigint', name: 'customer_id' }) customerId!: number;
  @Column({ type: 'bigint', name: 'sales_id' }) salesId!: number;
  @Column({ type: 'bigint', name: 'call_session_id' }) @Index('uk_call') callSessionId!: number;
  @Column({ type: 'varchar', length: 32, name: 'reason_code' }) reasonCode!: string;
  @Column({ type: 'datetime', precision: 3, name: 'touched_at' }) touchedAt!: Date;
  @Column({ type: 'tinyint', default: 1, name: 'is_counted' }) isCounted!: number;
  @Column({ type: 'bigint', nullable: true, name: 'merged_into_id' }) mergedIntoId!: number | null;
  @Column({ type: 'int', default: 1, name: 'seq_in_cycle' }) seqInCycle!: number;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
