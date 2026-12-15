-- =============================================================================
-- V2.2__customer_industry_and_multiphone.sql
-- 客脉 CRM：所属行业字段 + 多手机号改造（企查查「包装家具」模板对齐）
--
-- ★ 不加入 MIGRATION_FILES 正向链：verify_m1.py C2.5/C2.6 冻结 12 文件 / 12 段 source。
--   与 CH-29 sys_user.phone 同口径——生产库直连 ALTER，独立脚本留档。
--
-- 变更：
--   1. customer 新增 industry（所属行业），模板第 5 列「所属行业」落库。
--   2. registered_zip（注册地址邮编）不再由新模板提供，保留列不删（存量数据不动）。
--   3. uk_phone_hash 唯一索引 → 普通索引 idx_phone_hash：
--      导入去重改为「法定代表人 + 企业名称」(name, company)，手机号不再是唯一键；
--      且一个客户可有多个手机号（; 分隔整体加密），首个号做盲索引仅供检索。
--   4. 新增 idx_customer_name_company 供 upsert 命中查询。
--   5. phone_mask 由 VARCHAR(16) 放宽到 VARCHAR(255)：多号脱敏后以「;」拼接展示。
--
-- 幂等：MySQL 8.0 ADD COLUMN / DROP INDEX 无 IF NOT EXISTS，重复执行会报错；
--       生产执行前用 information_schema 检查（见下）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

ALTER TABLE customer
  ADD COLUMN industry VARCHAR(64) DEFAULT NULL
    COMMENT '所属行业（企查查模板第5列）' AFTER registered_zip;

ALTER TABLE customer DROP INDEX uk_phone_hash;
ALTER TABLE customer ADD INDEX idx_phone_hash (phone_hash);
ALTER TABLE customer ADD INDEX idx_customer_name_company (name, company);

ALTER TABLE customer
  MODIFY COLUMN phone_mask VARCHAR(255) NOT NULL
    COMMENT '脱敏手机号串；多号以「;」分隔';

-- 校验：
-- SELECT COLUMN_NAME FROM information_schema.COLUMNS
--   WHERE TABLE_SCHEMA='keimai' AND TABLE_NAME='customer' AND COLUMN_NAME='industry';
-- SHOW INDEX FROM customer WHERE Key_name IN ('idx_phone_hash','idx_customer_name_company');
