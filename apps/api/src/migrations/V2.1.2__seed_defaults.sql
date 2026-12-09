-- =============================================================================
-- V2.1.2__seed_defaults.sql
-- R-B / R-E / R-A 默认配置收敛。执行顺序 11 / 11（最后一个正向脚本）。
--
-- R-B：废止三个回流键（次数门槛 / 30 分钟次数防抖 / 月内回流上限），
--      对应超限升级、人工处理工单与相应事件一并废止；
--      24h 冷却（CFG_COOLDOWN_HOURS）为唯一防刷机制；
--      customer_invalid_touch 仅留痕，manual_ticket 本迭代不产生记录。
-- R-E：新增 CFG_FOLLOWUP_HARD_GATE_ENABLED=FALSE（默认软提醒，不硬阻断拨打）。
-- R-A： USER 作用域开关与 GLOBAL 目标键做幂等收敛（与顺序 3 的种子同值）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【1】R-B 废止三个回流键。DELETE 幂等；若历史库从未写入则影响 0 行。
--     这三个键名只在本清理语句中出现，运行期代码与配置种子均不再读取。
-- -----------------------------------------------------------------------------
DELETE FROM sys_config
 WHERE config_key IN (
   'CFG_RETURN_N',
   'CFG_TOUCH_DEBOUNCE_MIN',
   'CFG_RETURN_LIMIT_MONTH'
 );

-- -----------------------------------------------------------------------------
-- 【2】R-B / R-E / R-A 收敛到最终默认值。
--     使用 INSERT ... ON DUPLICATE KEY UPDATE 保证可重复执行且不留空值。
-- -----------------------------------------------------------------------------
INSERT INTO sys_config
  (config_key, config_value, value_type, scope, scope_id, description)
VALUES
  ('CFG_COOLDOWN_HOURS',              '24',    'INT',  'GLOBAL', 0, 'R-B 唯一防刷机制：回流后来源业务员 24h 冷却'),
  ('CFG_FOLLOWUP_HARD_GATE_ENABLED',  'FALSE', 'BOOL', 'GLOBAL', 0, 'R-E 待补录默认软提醒，不硬阻断拨打与抢领'),
  ('CFG_PERF_USER_SCOPE_ENABLED',     'TRUE',  'BOOL', 'GLOBAL', 0, 'R-A 启用绩效 USER 作用域'),
  ('CFG_PERF_GLOBAL_MONTHLY_TARGET',  '660',   'INT',  'GLOBAL', 0, 'R-A GLOBAL 月目标，结算基准之一'),
  ('CFG_PERF_GLOBAL_DAILY_TARGET',    '30',    'INT',  'GLOBAL', 0, 'R-A GLOBAL 日目标，不直接参与结算'),
  ('CFG_PLAIN_EXPORT_ENABLED',        'FALSE', 'BOOL', 'GLOBAL', 0, '明文导出专项审批默认关闭')
ON DUPLICATE KEY UPDATE
  config_value = VALUES(config_value),
  value_type   = VALUES(value_type),
  description  = VALUES(description),
  updated_at   = CURRENT_TIMESTAMP(3);

-- -----------------------------------------------------------------------------
-- 【3】静态验收要点
--   * SELECT COUNT(*) FROM sys_config WHERE config_key IN
--       ('CFG_RETURN_N','CFG_TOUCH_DEBOUNCE_MIN','CFG_RETURN_LIMIT_MONTH');  -> 0
--   * 事件目录（packages/shared/src/events/event-catalog.ts）中不存在超限升级事件；
--   * 模板事件只有 template.changed 与 template.ownership_transferred；
--   * 模板相关表不存在任何浏览行为采集结构，tpl_favorite 仅三列。
-- -----------------------------------------------------------------------------

-- 脚本结束。正向执行链到此结束；回滚脚本不参与。
