-- =============================================================================
-- V2.1.1__rollback_v1_templates.sql
-- V1.0 存量三条模板迁移的回滚脚本。执行顺序 7 / 11，**forward=false**。
--
-- ★ 不参与正向执行：仅在回滚演练 / 异常处置时由 ADMIN 手工调用。
-- ★ 快照表不可删；回滚只把三条分层字段还原为「V1.0 语义等价态」，
--   不 DROP 任何新增列（保证其他公共/私有模板不受影响），
--   不恢复已被废止的旧唯一索引，正文与更新人/更新时间全程零改写。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

DELIMITER $$
DROP PROCEDURE IF EXISTS km_rollback_v1_templates$$
CREATE PROCEDURE km_rollback_v1_templates(IN p_batch VARCHAR(32), IN p_operator BIGINT)
BEGIN
  DECLARE v_count INT DEFAULT 0;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT COUNT(*) INTO v_count
    FROM tpl_template_migration_snapshot
   WHERE batch_no = p_batch;

  IF v_count = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = '40926 rollback snapshot batch not found';
  END IF;

  -- ① 摘除默认兜底标记并回到 ADD COLUMN 默认语义；正文零改写
  UPDATE tpl_template t
    JOIN tpl_template_migration_snapshot s
      ON s.template_id = t.id AND s.batch_no = p_batch
     SET t.is_system_default = 0,
         t.scope             = 'PRIVATE',
         t.`partition`       = 'GLOBAL',
         t.status            = 'ENABLED',
         t.transfer_status   = 'NONE',
         t.transferred_from  = NULL,
         t.transferred_at    = NULL,
         t.assigned_by       = NULL,
         t.version           = t.version + 1
   WHERE t.id = s.template_id;

  -- ② 双写回滚留痕
  INSERT INTO tpl_change_log
    (template_id, action, before_snapshot, after_snapshot, diff,
     operator_id, operator_role, change_reason, created_at)
  SELECT t.id, 'ROLLBACK',
         JSON_OBJECT('content', s.content, 'is_system_default', 1, 'scope', 'PUBLIC'),
         JSON_OBJECT('content', t.content, 'is_system_default', 0, 'scope', 'PRIVATE'),
         JSON_OBJECT('reverted', JSON_ARRAY('scope', 'is_system_default', 'status', 'version',
                                            'transfer_status'),
                     'snapshotBatch', p_batch, 'contentUnchanged', TRUE),
         p_operator, 'ADMIN', '按迁移前快照回滚（正文/更新人/更新时间逐字未改）', NOW(3)
    FROM tpl_template t
    JOIN tpl_template_migration_snapshot s
      ON s.template_id = t.id AND s.batch_no = p_batch;

  INSERT INTO sys_operation_log
    (user_id, action, target, detail, biz_type, biz_id, ip, created_at)
  VALUES
    (p_operator, 'TEMPLATE_MIGRATE_ROLLBACK', 'tpl_template',
     JSON_OBJECT('batchNo', p_batch, 'snapshotKept', TRUE, 'columnsDropped', FALSE),
     'TEMPLATE', NULL, '127.0.0.1', NOW(3));

  -- ③ 复位幂等标记，允许重跑迁移；快照行永久保留
  INSERT INTO sys_config
    (config_key, config_value, value_type, scope, scope_id, description)
  VALUES
    ('CFG_TPL_V1_MIGRATED', 'FALSE', 'BOOL', 'GLOBAL', 0, 'V1.0 存量三条模板迁移完成标记')
  ON DUPLICATE KEY UPDATE
    config_value = 'FALSE',
    updated_at   = CURRENT_TIMESTAMP(3);

  COMMIT;
END$$
DELIMITER ;

-- 手工回滚时执行（默认不执行，避免误操作；过程保留供 DBA 直接调用）：
--   CALL km_rollback_v1_templates('TPL-V1-MIG-20261112-001', 1);
-- 正向执行链不调用该过程，因此 MIGRATION_FILES 中此项 forward=false。

-- 说明：演练方式为先单独调用上面的 CALL，再按 MIGRATION_EXECUTION_ORDER 重跑迁移，
--       最后执行 V2.1.1__migrate_v1_templates.sql 末尾的四项校验。

-- 脚本结束。
