-- =============================================================================
-- V2.1__seed_enums_and_config.sql
-- sys_config 种子数据。执行顺序 3 / 11。
--
-- 值与 packages/shared/src/constants/defaults.constant.ts 的 DEFAULT_CONFIG 一一对应，
-- 键名、value_type、默认值三处必须一致，禁止散落硬编码。
--
-- ★ L1 出厂阈值是代码常量 L1_FACTORY_DEFAULT_SEC=30，不入库、不可改。
-- ★ R-B 已废止三个回流键，本脚本不插入、不读取它们；
--   若 staging 历史库残留，由 V2.1.2__seed_defaults.sql 清理。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

INSERT INTO sys_config
  (config_key, config_value, value_type, scope, scope_id, description)
VALUES
  ('CFG_L2_DEFAULT_SEC',                  '30',     'INT',    'GLOBAL', 0, 'L2 全局默认阈值秒（唯一可编辑入口的默认值）'),
  ('CFG_COOLDOWN_HOURS',                  '24',     'INT',    'GLOBAL', 0, '回流冷却小时数，本迭代唯一防刷机制'),
  ('CFG_CLAIM_LIMIT',                     '200',    'INT',    'GLOBAL', 0, '在池保有客户数上限'),
  ('CFG_TAG_MAX_PER_FOLLOWUP',            '5',      'INT',    'GLOBAL', 0, '单次跟进业务标签上限'),
  ('CFG_TOKEN_TTL_SEC',                   '300',    'INT',    'GLOBAL', 0, 'callToken 活跃有效期秒 = issued_at + 300s'),
  ('CFG_TOKEN_SNAPSHOT_RETENTION_DAYS',   '30',     'INT',    'GLOBAL', 0, 'callToken 快照留存天数 = issued_at + 30d'),
  ('CFG_EXPORT_DAILY_PER_ACCOUNT',        '5',      'INT',    'GLOBAL', 0, '单账号每日导出次数'),
  ('CFG_EXPORT_DAILY_FULL',               '2',      'INT',    'GLOBAL', 0, '单账号每日全量导出次数'),
  ('CFG_EXPORT_MAX_MONTHS',               '12',     'INT',    'GLOBAL', 0, '单次导出最大跨度月数'),
  ('CFG_EXPORT_LINK_TTL_HOURS',           '24',     'INT',    'GLOBAL', 0, '导出链接有效小时数'),
  ('CFG_UNCLAIMED_TTL_HOURS',             '24',     'INT',    'GLOBAL', 0, '待认领通话有效小时数'),
  ('CFG_MIN_APP_VERSION',                 '2.1.0',  'STRING', 'GLOBAL', 0, '最低 APP 版本门禁，低于此版本返回 42207'),
  ('CFG_SUPERVISOR_CAN_SET_L3',           'TRUE',   'BOOL',   'GLOBAL', 0, '默认允许 SUPERVISOR 设客户级阈值（限所辖）'),
  ('CFG_PLAIN_EXPORT_ENABLED',            'FALSE',  'BOOL',   'GLOBAL', 0, '明文导出专项审批默认关闭'),
  ('CFG_PERF_USER_SCOPE_ENABLED',         'TRUE',   'BOOL',   'GLOBAL', 0, 'R-A 启用绩效 USER 作用域'),
  ('CFG_PERF_GLOBAL_MONTHLY_TARGET',      '660',    'INT',    'GLOBAL', 0, 'GLOBAL 月目标通数，结算基准之一'),
  ('CFG_PERF_GLOBAL_DAILY_TARGET',        '30',     'INT',    'GLOBAL', 0, 'GLOBAL 日目标通数，不直接参与结算'),
  ('CFG_FOLLOWUP_HARD_GATE_ENABLED',      'FALSE',  'BOOL',   'GLOBAL', 0, 'R-E 待补录默认软提醒，不硬阻断拨打')
ON DUPLICATE KEY UPDATE
  config_value = VALUES(config_value),
  value_type   = VALUES(value_type),
  description  = VALUES(description),
  updated_at   = CURRENT_TIMESTAMP(3);

-- 幂等校验：以上 18 个键各恰好一行（GLOBAL / scope_id=0）。
-- SELECT config_key, COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0
--  GROUP BY config_key HAVING COUNT(*) <> 1;   -- 期望 0 行

-- 脚本结束。
