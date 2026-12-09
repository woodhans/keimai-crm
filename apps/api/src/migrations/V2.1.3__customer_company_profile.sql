-- =============================================================================
-- V2.1.3__customer_company_profile.sql
-- 客户工商档案字段（企查查高级搜索导出模板对齐）。执行顺序 11 / 11。
--
-- 背景：客户资料页改用企查查导出模板导入，模板列除既有「法定代表人 / 有效手机号」
-- 外还带「成立日期 / 注册地址 / 注册地址邮编 / 更多电话」。这四列原先无处落库。
--
-- 兼容总原则：全部新列 ADD COLUMN ... DEFAULT NULL，零删列、零改既有判定逻辑、
-- 零回填、零物理外键；存量行四列恒为 NULL，前端按「—」展示。
--
-- ★ 字段语义：
--   establish_date      成立日期，DATE；仅展示与筛选，不参与任何判定
--   registered_address  注册地址，VARCHAR(255)
--   registered_zip      注册地址邮编，VARCHAR(16)（模板为 6 位数字，按字符串存，保留前导 0）
--   more_phones         更多电话，VARCHAR(255)；模板可能给「-」或多个号码，原样保留
--
-- ★ 为什么 registered_zip 用 VARCHAR 而不是 INT：邮编存在前导 0（如 010000），
--   数值化会丢位；且不做任何数值运算。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

ALTER TABLE customer
  ADD COLUMN establish_date DATE DEFAULT NULL
    COMMENT '成立日期（企查查模板）；仅展示，不参与判定',
  ADD COLUMN registered_address VARCHAR(255) DEFAULT NULL
    COMMENT '注册地址（企查查模板）',
  ADD COLUMN registered_zip VARCHAR(16) DEFAULT NULL
    COMMENT '注册地址邮编（企查查模板）；字符串存，保留前导 0',
  ADD COLUMN more_phones VARCHAR(255) DEFAULT NULL
    COMMENT '更多电话（企查查模板）；「-」或多个号码原样保留';
