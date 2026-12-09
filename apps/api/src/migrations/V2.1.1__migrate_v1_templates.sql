-- =============================================================================
-- V2.1.1__migrate_v1_templates.sql
-- V1.0 存量三条模板（VERIFY / INTRO / INTENT）无损转换。执行顺序 6 / 11。
--
-- 前置：V2.1.1__alter_tpl_template.sql（新列与部分唯一索引）、
--       V2.1.1__create_template_tables.sql（快照表与变更留痕表）均已执行。
--
-- ★ 逐字保留原五列：id / type / content / updated_by / updated_at 零改写；
--   仅补齐分层字段：PUBLIC + GLOBAL + is_system_default=1 + ENABLED + owner NULL。
-- ★ 迁移前快照 + 幂等守卫 + 内容哈希强校验；任一不一致整体回滚。
-- ★ 迁移与回滚都写 sys_operation_log + tpl_change_log 双留痕，快照表不可删。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

DELIMITER $$
DROP PROCEDURE IF EXISTS km_migrate_v1_templates$$
CREATE PROCEDURE km_migrate_v1_templates(IN p_batch VARCHAR(32), IN p_operator BIGINT)
BEGIN
  DECLARE v_migrated VARCHAR(16) DEFAULT 'FALSE';
  DECLARE v_bad INT DEFAULT 0;
  DECLARE v_snapshot_count INT DEFAULT 0;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT COALESCE(MAX(config_value), 'FALSE') INTO v_migrated
    FROM sys_config
   WHERE config_key = 'CFG_TPL_V1_MIGRATED'
     AND scope = 'GLOBAL'
     AND scope_id = 0;

  IF v_migrated <> 'TRUE' THEN

    -- ① 迁移前快照：逐字保存原五列 + 正文 SHA256
    INSERT INTO tpl_template_migration_snapshot
      (batch_no, template_id, type, content, content_hash, updated_by, updated_at, migrated_at)
    SELECT p_batch, t.id, t.type, t.content, SHA2(t.content, 256), t.updated_by, t.updated_at, NOW(3)
      FROM tpl_template t
     WHERE t.type IN ('VERIFY', 'INTRO', 'INTENT')
       AND NOT EXISTS (
             SELECT 1 FROM tpl_template_migration_snapshot s
              WHERE s.batch_no = p_batch AND s.template_id = t.id
           );

    SELECT COUNT(*) INTO v_snapshot_count
      FROM tpl_template_migration_snapshot
     WHERE batch_no = p_batch;

    IF v_snapshot_count <> 3 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = '40926 V1.0 template snapshot count is not 3, migration aborted';
    END IF;

    -- ② 仅补齐分层字段；id / type / content / updated_by / updated_at 全程零改写
    UPDATE tpl_template t
      JOIN tpl_template_migration_snapshot s
        ON s.template_id = t.id AND s.batch_no = p_batch
       SET t.scope             = 'PUBLIC',
           t.`partition`       = 'GLOBAL',
           t.owner_id          = NULL,
           t.title             = CASE t.type
                                  WHEN 'VERIFY' THEN '验证申请语（系统默认）'
                                  WHEN 'INTRO'  THEN '公司介绍（系统默认）'
                                  WHEN 'INTENT' THEN '合作意向短语（系统默认）'
                                END,
           t.is_system_default = 1,
           t.status            = 'ENABLED',
           t.deleted_at        = NULL,
           t.version           = 0,
           t.transfer_status   = 'NONE',
           t.created_by        = s.updated_by,
           t.created_at        = s.updated_at;

    -- ③ 无损校验：正文哈希、类型、更新人、更新时间、每类恰 1 条默认行
    SELECT COUNT(*) INTO v_bad
      FROM tpl_template_migration_snapshot s
      JOIN tpl_template t ON t.id = s.template_id
     WHERE s.batch_no = p_batch
       AND (
            SHA2(t.content, 256) <> s.content_hash
         OR t.type <> s.type
         OR NOT (t.updated_by <=> s.updated_by)
         OR NOT (t.updated_at <=> s.updated_at)
         OR t.scope <> 'PUBLIC'
         OR t.`partition` <> 'GLOBAL'
         OR t.is_system_default <> 1
         OR t.status <> 'ENABLED'
         OR t.owner_id IS NOT NULL
       );

    IF v_bad > 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = '40926 template content or metadata changed, migration aborted';
    END IF;

    SELECT COUNT(*) INTO v_bad
      FROM (
            SELECT type FROM tpl_template
             WHERE scope = 'PUBLIC' AND `partition` = 'GLOBAL'
               AND is_system_default = 1 AND status = 'ENABLED' AND owner_id IS NULL
               AND type IN ('VERIFY', 'INTRO', 'INTENT')
             GROUP BY type HAVING COUNT(*) <> 1
           ) d;
    IF v_bad > 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = '40926 system default row count per type is not exactly 1';
    END IF;

    -- ④ 双写留痕
    INSERT INTO tpl_change_log
      (template_id, action, before_snapshot, after_snapshot, diff,
       operator_id, operator_role, change_reason, created_at)
    SELECT t.id, 'MIGRATE',
           JSON_OBJECT('id', s.template_id, 'type', s.type, 'content', s.content,
                       'updated_by', s.updated_by, 'updated_at', s.updated_at),
           JSON_OBJECT('id', t.id, 'type', t.type, 'content', t.content,
                       'scope', t.scope, 'partition', t.`partition`,
                       'is_system_default', t.is_system_default, 'status', t.status),
           JSON_OBJECT('added', JSON_ARRAY('scope', 'partition', 'owner_id', 'title',
                                           'is_system_default', 'status', 'version'),
                       'unchanged', JSON_ARRAY('id', 'type', 'content', 'updated_by', 'updated_at')),
           p_operator, 'ADMIN', 'V1.0 存量三条模板无损迁移（CH-13）', NOW(3)
      FROM tpl_template t
      JOIN tpl_template_migration_snapshot s
        ON s.template_id = t.id AND s.batch_no = p_batch;

    INSERT INTO sys_operation_log
      (user_id, action, target, detail, biz_type, biz_id, ip, created_at)
    VALUES
      (p_operator, 'TEMPLATE_MIGRATE', 'tpl_template',
       JSON_OBJECT('batchNo', p_batch, 'count', v_snapshot_count,
                   'checksumVerified', TRUE, 'rollbackBatch', p_batch),
       'TEMPLATE', NULL, '127.0.0.1', NOW(3));

    -- ⑤ 置幂等标记（行不存在时插入，不影响后续 seed 脚本）
    INSERT INTO sys_config
      (config_key, config_value, value_type, scope, scope_id, description)
    VALUES
      ('CFG_TPL_V1_MIGRATED', 'TRUE', 'BOOL', 'GLOBAL', 0, 'V1.0 存量三条模板迁移完成标记')
    ON DUPLICATE KEY UPDATE
      config_value = 'TRUE',
      updated_at   = CURRENT_TIMESTAMP(3);

  END IF;

  COMMIT;
END$$
DELIMITER ;

-- p_operator 为执行迁移的 ADMIN sys_user.id，由部署脚本注入；默认 1。
CALL km_migrate_v1_templates('TPL-V1-MIG-20261112-001', 1);
DROP PROCEDURE IF EXISTS km_migrate_v1_templates;

-- 迁移后校验 A：三条逐字一致
--   SELECT s.template_id, (SHA2(t.content,256)=s.content_hash) AS content_identical,
--          (t.type=s.type) AS type_identical,
--          (t.updated_by <=> s.updated_by) AS updater_identical,
--          (t.updated_at <=> s.updated_at) AS updatetime_identical
--     FROM tpl_template_migration_snapshot s JOIN tpl_template t ON t.id=s.template_id
--    WHERE s.batch_no='TPL-V1-MIG-20261112-001';   -- 期望 3 行且全部为 1
-- 迁移后校验 B：三类各 1 条公共系统默认行
--   SELECT type, COUNT(*) FROM tpl_template
--    WHERE scope='PUBLIC' AND `partition`='GLOBAL' AND is_system_default=1
--      AND status='ENABLED' AND owner_id IS NULL GROUP BY type;
-- 迁移后校验 C：APP 默认文案与迁移前逐字符一致（接口层比对）
-- 迁移后校验 D：sys_operation_log 存在 action='TEMPLATE_MIGRATE' 且 detail.rollbackBatch 非空

-- 脚本结束。
