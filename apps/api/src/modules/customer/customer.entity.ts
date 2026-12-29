/**
 * customer 实体：V1.0 基线 15 列 + V2.1 增量 19 列 + V2.1.3 工商档案 4 列 = 38 列，
 * 逐列对应迁移 SQL。
 * 零物理外键；owner_id NULL = 公共池；version 为抢领/分配的乐观锁。
 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

@Entity('customer')
export class CustomerEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number;

  @Column({ type: 'varchar', length: 64 })
  name!: string;

  /** AES-256-GCM 密文，永不出现在列表；详情仅按归属判定解密下发（ADMIN 全量 / 销售·主管仅自己名下与公共池）并留痕。 */
  /** CH-61：varbinary(2048) 容纳 255+ 字符多号码的 AES-GCM 密文。 */
  @Column({ type: 'varbinary', length: 2048, name: 'phone_enc' })
  phoneEnc!: Buffer;

  /** HMAC-SHA256 盲索引（首个手机号），普通索引 idx_phone_hash；去重已改按 name+company。 */
  @Column({ type: 'char', length: 64, name: 'phone_hash' })
  @Index('idx_phone_hash')
  phoneHash!: string;

  /** CH-61：多号脱敏后以「;」拼接，改为 TEXT 不设长度上限。 */
  @Column({ type: 'text', name: 'phone_mask' })
  phoneMask!: string;

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'wechat_id' })
  wechatId!: string | null;

  /** CH-59：备注不设字数上限（LONGTEXT）。 */
  @Column({ type: 'longtext' })
  remark!: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  company!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  title!: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  source!: string | null;

  @Column({ type: 'bigint', nullable: true, name: 'owner_id' })
  @Index('idx_owner_status')
  ownerId!: number | null;

  @Column({ type: 'bigint', nullable: true, name: 'task_id' })
  taskId!: number | null;

  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date;

  // ---------------- V2.1 增量 19 列（V2.1__alter_v1_tables.sql）----------------

  @Column({ type: 'varchar', length: 20, default: 'PENDING', name: 'pool_status' })
  @Index('idx_pool_status')
  poolStatus!: string;

  @Column({ type: 'int', default: 0, name: 'pool_return_seq' })
  poolReturnSeq!: number;

  @Column({ type: 'int', default: 0, name: 'month_return_count' })
  monthReturnCount!: number;

  @Column({ type: 'char', length: 7, nullable: true, name: 'month_return_month' })
  monthReturnMonth!: string | null;

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_returned_at' })
  lastReturnedAt!: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'last_return_reason_code' })
  lastReturnReasonCode!: string | null;

  @Column({ type: 'bigint', nullable: true, name: 'last_return_from_sales_id' })
  lastReturnFromSalesId!: number | null;

  @Column({ type: 'bigint', nullable: true, name: 'last_system_tag_id' })
  lastSystemTagId!: number | null;

  @Column({ type: 'int', nullable: true, name: 'effective_threshold_sec' })
  effectiveThresholdSec!: number | null;

  @Column({ type: 'varchar', length: 4, nullable: true, name: 'effective_threshold_level' })
  effectiveThresholdLevel!: string | null;

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'threshold_synced_at' })
  thresholdSyncedAt!: Date | null;

  @Column({ type: 'int', default: 0, name: 'cumulative_valid_calls' })
  cumulativeValidCalls!: number;

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_follow_at' })
  @Index('idx_last_follow')
  lastFollowAt!: Date | null;

  @Column({ type: 'tinyint', default: 1, name: 'never_assigned_flag' })
  neverAssignedFlag!: number;

  @Column({ type: 'int', default: 0, name: 'invalid_touch_count' })
  invalidTouchCount!: number;

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_invalid_touch_at' })
  lastInvalidTouchAt!: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'relation_reason_code' })
  relationReasonCode!: string | null;

  @Column({ type: 'json', nullable: true, name: 'relation_tag_ids' })
  relationTagIds!: number[] | null;

  @VersionColumn({ type: 'int', default: 0 })
  @Index('idx_owner_version')
  version!: number;

  // ---------------- V2.1.3 工商档案 4 列（V2.1.3__customer_company_profile.sql）----------------

  /** 成立日期（企查查模板）；仅展示，不参与任何判定。 */
  @Column({ type: 'date', nullable: true, name: 'establish_date' })
  establishDate!: string | Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'registered_address' })
  registeredAddress!: string | null;

  /** 字符串存，保留前导 0（如 010000）。 */
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'registered_zip' })
  registeredZip!: string | null;

  /** 所属行业（企查查模板第 5 列，V2.2 取代「注册地址邮编」）。 */
  @Column({ type: 'varchar', length: 64, nullable: true })
  industry!: string | null;

  /** 模板可能给「-」或多个号码，规范化时「-」转 NULL，其余原样保留。 */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'more_phones' })
  morePhones!: string | null;
}
