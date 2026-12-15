-- V2.3：通话记录留存实际拨打号码与销售备注（独立脚本，不进冻结迁移链）
-- 执行：mysql -uroot -p keimai < deploy/mysql/V2.3__call_phone_and_note.sql

ALTER TABLE call_session
  ADD COLUMN dialed_phone_enc VARBINARY(256) NULL COMMENT 'V2.3 实际拨打号码 AES-GCM 密文' AFTER phone_hash,
  ADD COLUMN dialed_phone_mask VARCHAR(32) NULL COMMENT 'V2.3 实际拨打号码脱敏展示' AFTER dialed_phone_enc,
  ADD COLUMN note VARCHAR(500) NULL COMMENT 'V2.3 通话备注' AFTER phone_account_component,
  ADD COLUMN note_updated_at DATETIME(3) NULL COMMENT 'V2.3 备注更新时间' AFTER note,
  ADD COLUMN note_updated_by BIGINT NULL COMMENT 'V2.3 备注更新人' AFTER note_updated_at;
