-- V2.4：APP 手动拨号、销售主卡/副卡、所属行业下拉（独立脚本，不进冻结迁移链）
-- 执行：mysql -uroot -p keimai < deploy/mysql/V2.4__manual_dial_sim_and_industries.sql
-- 执行前建议备份：mysqldump -uroot -p keimai > /root/keimai_before_v24.sql

ALTER TABLE sys_user
  ADD COLUMN sim_phones VARCHAR(255) NULL COMMENT 'CH-50 主卡;副卡1;副卡2' AFTER phone;

ALTER TABLE call_token_ledger
  MODIFY COLUMN customer_id BIGINT NULL COMMENT 'CH-49 手动拨号可为 NULL',
  ADD COLUMN source_sim VARCHAR(20) NULL COMMENT 'CH-50 本次呼叫使用的主/副卡号码' AFTER sales_id;

ALTER TABLE call_session
  ADD COLUMN source_sim VARCHAR(20) NULL COMMENT 'CH-50 本次呼叫使用的主/副卡号码' AFTER sales_id;
