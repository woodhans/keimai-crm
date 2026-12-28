/** callToken 台账与 call_session 实体；列集合逐字取自 V2.1__create_increment_tables.sql。 */

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  CALL_TOKEN_STATUS,
  QUEUE_TYPE,
  REVIEW_STATUS,
  type CallTokenStatus,
  type Confidence,
  type QueueType,
  type ReviewStatus,
  type ThresholdLevel,
} from '@keimai/shared';

@Entity('call_token_ledger')
export class CallTokenLedgerEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  @Column({ type: 'varchar', length: 64, name: 'call_token' })
  @Index('uk_token')
  callToken!: string;

  @Column({ type: 'bigint', name: 'sales_id' }) @Index('idx_sales_issued') salesId!: number;
  /** CH-50：本次呼叫使用的销售主卡/副卡号码。 */
  @Column({ type: 'varchar', length: 20, nullable: true, name: 'source_sim' })
  sourceSim!: string | null;
  /** CH-49：手动拨号无关联客户时为 NULL。 */
  @Column({ type: 'bigint', nullable: true, name: 'customer_id' }) @Index('idx_customer') customerId!:
    number | null;
  @Column({ type: 'char', length: 64, name: 'phone_hash' }) phoneHash!: string;
  @Column({ type: 'varchar', length: 64, name: 'sales_name_snapshot' }) salesNameSnapshot!: string;
  @Column({ type: 'int', name: 'threshold_snapshot_sec' }) thresholdSnapshotSec!: number;
  @Column({ type: 'varchar', length: 4, name: 'threshold_level' }) thresholdLevel!: ThresholdLevel;
  @Column({ type: 'bigint', nullable: true, name: 'threshold_config_id' })
  thresholdConfigId!: number | null;
  @Column({ type: 'datetime', precision: 3, name: 'issued_at' }) issuedAt!: Date;
  @Column({ type: 'datetime', precision: 3, name: 'active_expires_at' }) activeExpiresAt!: Date;
  @Column({ type: 'datetime', precision: 3, name: 'snapshot_retain_until' })
  @Index('idx_retain')
  snapshotRetainUntil!: Date;
  @Column({ type: 'varchar', length: 16, default: CALL_TOKEN_STATUS.ISSUED })
  status!: CallTokenStatus;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'used_at' }) usedAt!: Date | null;
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'app_version' })
  appVersion!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'device_id' }) deviceId!:
    string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}

@Entity('call_session')
export class CallSessionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  @Column({ type: 'varchar', length: 64, name: 'call_token' })
  @Index('uk_token')
  callToken!: string;

  @Column({ type: 'bigint', nullable: true, name: 'customer_id' })
  @Index('idx_customer')
  customerId!: number | null;

  @Column({ type: 'bigint', name: 'sales_id' }) @Index('idx_sales_month_valid') salesId!: number;
  /** CH-50：本次呼叫使用的销售主卡/副卡号码。 */
  @Column({ type: 'varchar', length: 20, nullable: true, name: 'source_sim' })
  sourceSim!: string | null;
  @Column({ type: 'char', length: 64, name: 'phone_hash' }) phoneHash!: string;
  /** V2.3：实际拨打号码密文，供通话记录续拨；老记录为 null。 */
  @Column({ type: 'varbinary', length: 256, nullable: true, name: 'dialed_phone_enc' })
  dialedPhoneEnc!: Buffer | null;
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'dialed_phone_mask' })
  dialedPhoneMask!: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) note!: string | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'note_updated_at' })
  noteUpdatedAt!: Date | null;
  @Column({ type: 'bigint', nullable: true, name: 'note_updated_by' }) noteUpdatedBy!: number | null;
  /** CH-56：录音是否已入库（音频二进制见 call_recording）。 */
  @Column({ type: 'tinyint', default: 0, name: 'has_recording' }) hasRecording!: number;
  @Column({ type: 'varchar', length: 12 }) direction!: string;
  @Column({ type: 'datetime', precision: 3, name: 'dial_at' })
  @Index('idx_sales_date')
  dialAt!: Date;
  @Column({ type: 'bigint', name: 'call_date_ms' }) callDateMs!: number;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'answer_at' })
  answerAt!: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'end_at' }) endAt!: Date | null;
  @Column({ type: 'int', default: 0, name: 'duration_sec' }) durationSec!: number;

  @Column({ type: 'tinyint', default: 0, name: 'is_valid' })
  @Index('idx_sales_month_valid')
  isValid!: number;

  @Column({ type: 'int', name: 'threshold_snapshot_sec' }) thresholdSnapshotSec!: number;
  @Column({ type: 'varchar', length: 4, name: 'threshold_level' }) thresholdLevel!: ThresholdLevel;
  @Column({ type: 'datetime', precision: 3, name: 'threshold_issued_at' }) thresholdIssuedAt!: Date;

  @Column({ type: 'char', length: 7, name: 'belong_month' })
  @Index('idx_sales_month_valid')
  belongMonth!: string;

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'reason_code' }) reasonCode!:
    string | null;

  // name 必须显式映射：TypeORM 默认用属性名（驼峰 queueType）作列名，
  // 而建表脚本的列是下划线 queue_type —— 不映射会报 Unknown column 's.queueType'。
  @Column({ type: 'varchar', length: 20, name: 'queue_type', default: QUEUE_TYPE.NORMAL })
  queueType!: QueueType;
  @Column({ type: 'varchar', length: 24, name: 'data_source' }) dataSource!: string;
  @Column({ type: 'varchar', length: 8 }) confidence!: Confidence;
  // 同上：显式映射到建表列 review_status。
  @Column({ type: 'varchar', length: 16, name: 'review_status', default: REVIEW_STATUS.NONE })
  reviewStatus!: ReviewStatus;
  @Column({ type: 'bigint', nullable: true, name: 'reviewed_by' }) reviewedBy!: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'reviewed_at' })
  reviewedAt!: Date | null;

  @Column({ type: 'tinyint', default: 0, name: 'is_counted_performance' })
  @Index('idx_month_valid')
  isCountedPerformance!: number;

  @Column({ type: 'tinyint', default: 1, name: 'ownership_valid' }) ownershipValid!: number;
  @Column({ type: 'varchar', length: 128, nullable: true, name: 'phone_account_component' })
  phoneAccountComponent!: string | null;

  @Column({ type: 'char', length: 64, name: 'dedup_key' })
  @Index('uk_dedup')
  dedupKey!: string;

  @Column({ type: 'char', length: 64, name: 'checksum' }) checksum!: string;
  @Column({ type: 'datetime', precision: 3, name: 'reported_at' }) reportedAt!: Date;
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'app_version' }) appVersion!:
    string | null;
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'device_id' }) deviceId!:
    string | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' }) updatedAt!: Date;
}

/** CH-56：通话录音二进制存储；与 call_session 一一对应。 */
@Entity('call_recording')
export class CallRecordingEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id!: number;

  @Column({ type: 'bigint', name: 'call_session_id' })
  @Index('uk_call_session', { unique: true })
  callSessionId!: number;

  @Column({ type: 'varchar', length: 64, default: 'audio/mp4' }) mime!: string;
  @Column({ type: 'bigint', name: 'file_size' }) fileSize!: number;
  @Column({ type: 'int', default: 0, name: 'duration_sec' }) durationSec!: number;
  @Column({ type: 'longblob', name: 'audio_blob' }) audioBlob!: Buffer;
  @Column({ type: 'bigint', nullable: true, name: 'uploaded_by' }) uploadedBy!: number | null;
  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' }) createdAt!: Date;
}
