-- =============================================================================
-- V2.1.1__seed_templates.sql
-- 话术模板相关 sys_config 种子（设计 §15.1.7）。执行顺序 8 / 11。
--
-- ★ 幂等收敛：ON DUPLICATE KEY UPDATE 只刷新说明文案，不覆盖 config_value。
--   这保证本脚本即使排在迁移脚本之后执行，也不会把 CFG_TPL_V1_MIGRATED
--   从 TRUE 重置为 FALSE（重跑迁移守卫失效）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

INSERT INTO sys_config
  (config_key, config_value, value_type, scope, scope_id, description)
VALUES
  ('CFG_TPL_V1_MIGRATED',              'FALSE', 'BOOL', 'GLOBAL', 0, 'V1.0 存量三条模板迁移完成标记（幂等守卫）'),
  ('CFG_TPL_ATTACH_MAX_COUNT',         '5',     'INT',  'GLOBAL', 0, '单模板附件数上限'),
  ('CFG_TPL_ATTACH_TOTAL_MB',          '100',   'INT',  'GLOBAL', 0, '单模板附件合计 MB 上限'),
  ('CFG_TPL_FILE_MB',                  '20',    'INT',  'GLOBAL', 0, '普通单文件 MB 上限'),
  ('CFG_TPL_AV_MB',                    '100',   'INT',  'GLOBAL', 0, '音视频单文件 MB 上限'),
  ('CFG_TPL_PRIVATE_RETENTION_DAYS',   '30',    'INT',  'GLOBAL', 0, '私有模板逻辑删除保留天数'),
  ('CFG_TPL_SIGNED_URL_TTL_SEC',       '300',   'INT',  'GLOBAL', 0, '附件短时效签名 URL TTL（秒）'),
  ('CFG_TPL_PRIVATE_MAX_PER_USER',     '50',    'INT',  'GLOBAL', 0, '每人私有模板条数上限'),
  ('CFG_TPL_PRIVATE_TOTAL_MB',         '200',   'INT',  'GLOBAL', 0, '每人私有附件累计 MB 上限'),
  ('CFG_TPL_DEPT_PARTITION_ENABLED',   'FALSE', 'BOOL', 'GLOBAL', 0, 'DEPT 分区开关，本迭代恒 FALSE'),
  ('CFG_TPL_SHARE_ENABLED',            'FALSE', 'BOOL', 'GLOBAL', 0, '本人授权共享例外开关，默认关闭'),
  ('CFG_TPL_AUDIT_EXCEPTION_ENABLED',  'FALSE', 'BOOL', 'GLOBAL', 0, '合规审计例外开关，默认关闭'),
  ('CFG_EXPORT_INCLUDE_TEMPLATE_TEXT', 'FALSE', 'BOOL', 'GLOBAL', 0, '沟通记录导出是否附带模板只读文本列，默认关闭')
ON DUPLICATE KEY UPDATE
  description = VALUES(description),
  updated_at  = CURRENT_TIMESTAMP(3);

-- 脚本结束。
