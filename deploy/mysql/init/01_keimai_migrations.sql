-- =============================================================================
-- 01_keimai_migrations.sql
-- KeiMai CRM V2.1 forward-only migration entrypoint（执行顺序 1）。
-- 规格来源：docs/技术文档_增量V2.1.md §16.3（KM-TDD-2026-002 V2.1.3）。
--
-- ★ 执行顺序（§16.1.2 / §16.3.1）：
--     00_v1_baseline.sql（顶层，字母序 00 先执行）→ 本入口 preflight →
--     11 条 forward SOURCE（逐条后置断言 + 台账落账）→ 收尾全局断言（KM_MIGRATE_OK）。
--     本入口**不再**是顶层唯一的 .sql 文件：顶层新增了 §16.1 规定的
--     00_v1_baseline.sql（V1.0 基线 DDL 的唯一可执行真值来源）。
--
-- ★ 字母序陷阱：官方镜像按 /docker-entrypoint-initdb.d 顶层文件名字母序执行 *.sql，
--   而 "V2.1.1__*" < "V2.1.2__*" < "V2.1__*"（'.' = 46 < '_' = 95）与正向顺序相反。
--   因此 11 个原始脚本（10 forward + 1 rollback-only）挂在 initdb.d 之外的
--   平级独立路径 /docker-entrypoint-initdb.d-migrations（只读挂载；扁平化修法，
--   避免只读父挂载下的嵌套 bind）；顶层只有基线与本入口，用 SOURCE 按
--   MIGRATION_EXECUTION_ORDER 显式保序加载；该路径不在 initdb.d 内，
--   不会被顶层的字母序扫描抢先执行。
--
-- ★ 挂载点（与 docker-compose.yml 三处一致：compose 挂载点 = 本文件路径 = 本文件注释）：
--     /docker-entrypoint-initdb.d            ← deploy/mysql/init（只读，父挂载）
--     /docker-entrypoint-initdb.d-migrations ← apps/api/src/migrations（只读，平级独立目标路径）
--   两个目标路径互不包含（嵌套 bind 会导致 mkdirat: read-only file system）。
--
-- ★ 迁移契约（§16.3.1 C1~C9）：
--     C1 基线前置断言 → C2 重复执行拒绝 → C3 逐条后置断言 → C4 迁移台账 →
--     C5 收尾全局断言 → C6 fail-closed 健康判据（compose）→ C7 半迁移不掩盖 →
--     C8 恢复口径唯一（down -v）→ C9 幂等口径写死（基线幂等 / 前向链非幂等）。
--   ★ 禁止 --force、禁止 DROP TABLE、禁止任何"忽略错误继续"的包装。
--     mysql 客户端遇错即中止 → 整批 SOURCE 停止 → 容器初始化失败 → 由 C6 的健康判据
--     把半迁移库标成 unhealthy，阻断 api / ws / scheduler 启动。
--
-- ★ V2.1.1__rollback_v1_templates.sql 是 rollback-only：既不出现在本入口，
--   也不在 km_schema_migration 台账中留行。
--
-- ★ initdb.d 只在数据卷为空时执行；补跑必须先 docker compose down -v（deploy/README.md）。
--   在**已迁移库**上重跑本入口是**预期行为**：preflight 会以 KM_MIGRATE_ABORT 干净拒绝，
--   库内状态零变化（§16.4.5 Q12）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【1】preflight：基线前置断言（C1）+ 重复执行拒绝（C2）
--     该过程由本入口自己创建 → 即使基线完全没跑，也能给出人类可读的失败消息
--     （而不是 "PROCEDURE km_assert does not exist"）。用完即 DROP。
--     顺序刻意放在最前：任何一条不通过都在**库内零变化**的前提下中止。
-- -----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS km_migrate_preflight;
DELIMITER $$
CREATE PROCEDURE km_migrate_preflight()
BEGIN
  DECLARE v_ledger_exists INT DEFAULT 0;
  DECLARE v_baseline_tables INT DEFAULT 0;
  DECLARE v_baseline_rows INT DEFAULT 0;
  DECLARE v_forward_done INT DEFAULT 0;

  -- 台账表是否存在
  SELECT COUNT(*) INTO v_ledger_exists
    FROM information_schema.tables
   WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
     AND table_name = 'km_schema_migration';

  -- 7 张 V1.0 基线表是否全部在位
  SELECT COUNT(*) INTO v_baseline_tables
    FROM information_schema.tables
   WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
     AND table_name IN ('sys_user','customer','task','verification_record',
                        'tpl_template','sys_notification','sys_operation_log');

  IF v_ledger_exists = 0 THEN
    IF v_baseline_tables <> 7 THEN
      SELECT CONCAT('[KM_MIGRATE_ABORT] V1.0 基线缺失：期望 7 张基线表，实测 ',
                    v_baseline_tables) AS km_diag;
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'KM_MIGRATE_ABORT: V1.0 baseline missing (expect 7 tables)';
    END IF;
    SELECT '[KM_MIGRATE_ABORT] 迁移台账 km_schema_migration 不存在' AS km_diag;
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'KM_MIGRATE_ABORT: ledger km_schema_migration missing';
  END IF;

  -- 台账存在 → 基线行必须恰为 1（BASELINE 阶段 DONE）
  SELECT COUNT(*) INTO v_baseline_rows
    FROM km_schema_migration
   WHERE phase = 'BASELINE' AND status = 'DONE';
  IF v_baseline_rows <> 1 THEN
    SELECT CONCAT('[KM_MIGRATE_ABORT] 台账存在但基线行缺失：期望 1，实测 ',
                  v_baseline_rows) AS km_diag;
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'KM_MIGRATE_ABORT: baseline ledger row missing';
  END IF;

  -- B4（§16.3.3 权威判定表）：FORWARD 段 DONE 行必须为 0（前向链非幂等，拒绝重复执行）
  SELECT COUNT(*) INTO v_forward_done
    FROM km_schema_migration
   WHERE phase = 'FORWARD' AND status = 'DONE';
  IF v_forward_done <> 0 THEN
    SELECT CONCAT('[KM_MIGRATE_ABORT] 检测到已执行的前向迁移，拒绝重复执行：FORWARD DONE 行数=',
                  v_forward_done) AS km_diag;
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'KM_MIGRATE_ABORT: forward migrations already executed, refuse re-run';
  END IF;

  -- B6（§16.3.3 权威判定表）：台账正常但 7 张 V1.0 基线表被删除 → 必须中止。
  --   否则放行后会在第 2 条 SOURCE 的 ALTER TABLE sys_user 上炸出无语义的
  --   ERROR 1146 Table doesn't exist；加这一条后入口第一句就给出人类可读消息。
  IF v_baseline_tables <> 7 THEN
    SELECT CONCAT('[KM_MIGRATE_ABORT] V1.0 基线表缺失（台账正常但表被删除）：期望 7，实测 ',
                  v_baseline_tables) AS km_diag;
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'KM_MIGRATE_ABORT: V1.0 baseline tables missing (expect 7)';
  END IF;
END$$
DELIMITER ;

CALL km_migrate_preflight();
DROP PROCEDURE IF EXISTS km_migrate_preflight;

-- -----------------------------------------------------------------------------
-- 【2】断言辅助过程（与 00_v1_baseline.sql Part 0-2 同签名、同语义）
--     这里做一次幂等重定义，保证「逐条后置断言」在入口侧自洽：
--     基线已建 → 同签名重建无副作用；基线未建 → preflight 已先行中止，绝不会走到这里。
-- -----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS km_assert;
DELIMITER $$
CREATE PROCEDURE km_assert(IN p_ok TINYINT, IN p_msg VARCHAR(255))
BEGIN
  IF p_ok IS NULL OR p_ok <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = p_msg;
  END IF;
END$$
DELIMITER ;

-- =============================================================================
-- 【3】11 条 forward：SOURCE → 逐条后置断言（C3）→ 台账落账（C4）
--     顺序真值 = apps/api/src/config/database.config.ts 的 MIGRATION_EXECUTION_ORDER
--     （11 个 forward 文件，不含 rollback-only，不含 BASELINE 基线）。
--     每条 SOURCE 之后立即断言该脚本的关键产物；断言不通过 → 中止，
--     消息含脚本名 + 缺失产物 + 期望/实测（诊断行先于 SIGNAL 输出到容器日志）。
-- =============================================================================

-- ---------------------------------------------------------------- 1 / 10 ----
-- V2.1__create_increment_tables.sql：24 张 V2.1 新表全部建成
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1__create_increment_tables.sql;
SET @km_n := (SELECT COUNT(*) FROM information_schema.tables
               WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
                 AND table_name IN ('sys_config','threshold_config','threshold_change_log',
                                    'call_token_ledger','call_session','call_review',
                                    'unclaimed_call','customer_invalid_touch','pool_return_record',
                                    'pool_cooldown','manual_ticket','customer_ownership_log',
                                    'customer_system_tag','tag_dictionary','customer_biz_tag',
                                    'follow_up','performance_rule','performance_result',
                                    'performance_recalc_log','performance_adjustment',
                                    'export_request','export_task','export_audit',
                                    'dashboard_daily_snapshot'));
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1__create_increment_tables.sql 期望新表=24 实测=',
              @km_n) AS km_diag;
CALL km_assert(@km_n = 24,
  'KM_MIGRATE_ABORT: V2.1__create_increment_tables.sql artifact missing (expect 24 tables)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1__create_increment_tables.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 2 / 10 ----
-- V2.1__alter_v1_tables.sql：6 个新列在位 + sys_notification.type 扩到 40
--                              + verification_record(12) / task(8) 零 ALTER 自证
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1__alter_v1_tables.sql;
SET @km_n := (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = DATABASE()
                 AND ( (table_name = 'sys_user'          AND column_name IN ('supervisor_id','dept_id'))
                    OR (table_name = 'customer'         AND column_name IN ('pool_status','version'))
                    OR (table_name = 'sys_operation_log' AND column_name IN ('biz_type','biz_id')) ));
SET @km_len := (SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'sys_notification' AND column_name = 'type');
SET @km_vr := (SELECT COUNT(*) FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'verification_record');
SET @km_tk := (SELECT COUNT(*) FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'task');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1__alter_v1_tables.sql 期望=6列/type=40/verification_record=12/task=8 实测=',
              @km_n, '/', COALESCE(@km_len, -1), '/', @km_vr, '/', @km_tk) AS km_diag;
CALL km_assert(@km_n = 6 AND @km_len = 40 AND @km_vr = 12 AND @km_tk = 8,
  'KM_MIGRATE_ABORT: V2.1__alter_v1_tables.sql artifact missing (cols/type/zero-ALTER)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1__alter_v1_tables.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 3 / 10 ----
-- V2.1__seed_enums_and_config.sql：18 个 GLOBAL 配置种子在位 + L2 默认阈值 = 30
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1__seed_enums_and_config.sql;
SET @km_n := (SELECT COUNT(*) FROM sys_config WHERE scope = 'GLOBAL' AND scope_id = 0);
SET @km_l2 := (SELECT COUNT(*) FROM sys_config
                WHERE config_key = 'CFG_L2_DEFAULT_SEC' AND scope = 'GLOBAL' AND scope_id = 0
                  AND config_value = '30');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1__seed_enums_and_config.sql 期望 GLOBAL>=18/L2=30 实测=',
              @km_n, '/', @km_l2) AS km_diag;
CALL km_assert(@km_n >= 18 AND @km_l2 = 1,
  'KM_MIGRATE_ABORT: V2.1__seed_enums_and_config.sql artifact missing (global cfg / L2)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1__seed_enums_and_config.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 4 / 10 ----
-- V2.1.1__alter_tpl_template.sql：3 个分层列在位 + 部分唯一索引在 + 旧 uk_type 已废止
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.1__alter_tpl_template.sql;
SET @km_n := (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = DATABASE() AND table_name = 'tpl_template'
                 AND column_name IN ('scope','partition','is_system_default'));
SET @km_uq := (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
                 WHERE table_schema = DATABASE() AND table_name = 'tpl_template'
                   AND index_name = 'uk_sys_default_per_type' AND non_unique = 0);
SET @km_legacy := (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
                     WHERE table_schema = DATABASE() AND table_name = 'tpl_template'
                       AND index_name = 'uk_type');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.1__alter_tpl_template.sql 期望=3列/uk_sys_default_per_type=1/uk_type=0 实测=',
              @km_n, '/', @km_uq, '/', @km_legacy) AS km_diag;
CALL km_assert(@km_n = 3 AND @km_uq = 1 AND @km_legacy = 0,
  'KM_MIGRATE_ABORT: V2.1.1__alter_tpl_template.sql artifact missing (layer cols/uk)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.1__alter_tpl_template.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 5 / 10 ----
-- V2.1.1__create_template_tables.sql：5 张模板表全部建成
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.1__create_template_tables.sql;
SET @km_n := (SELECT COUNT(*) FROM information_schema.tables
               WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
                 AND table_name IN ('tpl_attachment','tpl_favorite','tpl_change_log',
                                    'tpl_private_access_grant','tpl_template_migration_snapshot'));
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.1__create_template_tables.sql 期望模板表=5 实测=',
              @km_n) AS km_diag;
CALL km_assert(@km_n = 5,
  'KM_MIGRATE_ABORT: V2.1.1__create_template_tables.sql artifact missing (expect 5 tables)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.1__create_template_tables.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 6 / 10 ----
-- V2.1.1__migrate_v1_templates.sql：快照 3 行 + 幂等标记 TRUE + 三类各恰 1 条公共默认行
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.1__migrate_v1_templates.sql;
SET @km_n := (SELECT COUNT(*) FROM tpl_template_migration_snapshot
               WHERE batch_no = 'TPL-V1-MIG-20261112-001');
SET @km_flag := (SELECT COUNT(*) FROM sys_config
                  WHERE config_key = 'CFG_TPL_V1_MIGRATED' AND scope = 'GLOBAL' AND scope_id = 0
                    AND config_value = 'TRUE');
SET @km_def := (SELECT COUNT(*) FROM tpl_template
                 WHERE scope = 'PUBLIC' AND `partition` = 'GLOBAL' AND is_system_default = 1
                   AND status = 'ENABLED' AND owner_id IS NULL
                   AND type IN ('VERIFY','INTRO','INTENT'));
SET @km_bad := (SELECT COUNT(*) FROM (
                  SELECT type FROM tpl_template
                   WHERE scope = 'PUBLIC' AND `partition` = 'GLOBAL' AND is_system_default = 1
                     AND status = 'ENABLED' AND owner_id IS NULL
                     AND type IN ('VERIFY','INTRO','INTENT')
                   GROUP BY type HAVING COUNT(*) <> 1) d);
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.1__migrate_v1_templates.sql 期望=快照3/标记TRUE/默认行3(各1) 实测=',
              @km_n, '/', @km_flag, '/', @km_def, '(bad=', @km_bad, ')') AS km_diag;
CALL km_assert(@km_n = 3 AND @km_flag = 1 AND @km_def = 3 AND @km_bad = 0,
  'KM_MIGRATE_ABORT: V2.1.1__migrate_v1_templates.sql artifact missing (snapshot/flag)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.1__migrate_v1_templates.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 7 / 10 ----
-- V2.1.1__seed_templates.sql：全局配置收敛到 31 行 + 迁移标记未被重置为 FALSE
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.1__seed_templates.sql;
SET @km_n := (SELECT COUNT(*) FROM sys_config WHERE scope = 'GLOBAL' AND scope_id = 0);
SET @km_flag := (SELECT COUNT(*) FROM sys_config
                  WHERE config_key = 'CFG_TPL_V1_MIGRATED' AND scope = 'GLOBAL' AND scope_id = 0
                    AND config_value = 'TRUE');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.1__seed_templates.sql 期望 GLOBAL=31/标记TRUE 实测=',
              @km_n, '/', @km_flag) AS km_diag;
CALL km_assert(@km_n = 31 AND @km_flag = 1,
  'KM_MIGRATE_ABORT: V2.1.1__seed_templates.sql artifact missing (global cfg = 31)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.1__seed_templates.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 8 / 10 ----
-- V2.1.2__perf_user_scope.sql：当月 GLOBAL 绩效基线 1 行 + 结算快照列 + USER 作用域索引
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.2__perf_user_scope.sql;
SET @km_n := (SELECT COUNT(*) FROM performance_rule
               WHERE month = DATE_FORMAT(NOW(), '%Y-%m') AND scope_type = 'GLOBAL');
SET @km_col := (SELECT COUNT(*) FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'performance_result'
                   AND column_name = 'rule_scope_snapshot');
SET @km_idx := (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
                 WHERE table_schema = DATABASE() AND table_name = 'performance_rule'
                   AND index_name = 'idx_user_scope');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.2__perf_user_scope.sql 期望=当月GLOBAL 1行/快照列1/idx_user_scope 1 实测=',
              @km_n, '/', @km_col, '/', @km_idx) AS km_diag;
CALL km_assert(@km_n = 1 AND @km_col = 1 AND @km_idx = 1,
  'KM_MIGRATE_ABORT: V2.1.2__perf_user_scope.sql artifact missing (rule/snapshot/idx)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.2__perf_user_scope.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- ---------------------------------------------------------------- 9 / 10 ----
-- V2.1.2__alter_tpl_transfer.sql：移交留痕列 + tpl_change_log.action 扩长 + 移交索引
--   ★ 索引归属说明：idx_transfer_batch 建在 **tpl_template**（transfer_batch_no, transfer_status），
--     tpl_change_log 上新增的是 idx_action (action, created_at) —— 与脚本正文一致。
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.2__alter_tpl_transfer.sql;
SET @km_col := (SELECT COUNT(*) FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'tpl_template'
                   AND column_name = 'origin_owner_id');
SET @km_len := (SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'tpl_change_log' AND column_name = 'action');
SET @km_idx := (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
                 WHERE table_schema = DATABASE() AND table_name = 'tpl_template'
                   AND index_name = 'idx_transfer_batch');
SET @km_idx2 := (SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
                  WHERE table_schema = DATABASE() AND table_name = 'tpl_change_log'
                    AND index_name = 'idx_action');
-- ★ 列级校验（§16.3.3 判据表第 9 行）：索引存在**且**列序列（按 SEQ_IN_INDEX 升序）
--   逐字等于 transfer_batch_no,transfer_status / action,created_at。
--   NULL 安全：索引不存在 → GROUP_CONCAT 返回 NULL → 比较求值为 NULL →
--   km_assert 的 `p_ok IS NULL OR p_ok <> 1` 命中 → 仍以 artifact missing 中止，
--   **不存在「NULL 时跳过列比较」的静默通过分支**。
SET @km_cols1 := (SELECT GROUP_CONCAT(s.COLUMN_NAME ORDER BY s.SEQ_IN_INDEX SEPARATOR ',')
                   FROM information_schema.statistics s
                  WHERE s.TABLE_SCHEMA = DATABASE() AND s.TABLE_NAME = 'tpl_template'
                    AND s.INDEX_NAME = 'idx_transfer_batch');
SET @km_cols2 := (SELECT GROUP_CONCAT(s.COLUMN_NAME ORDER BY s.SEQ_IN_INDEX SEPARATOR ',')
                   FROM information_schema.statistics s
                  WHERE s.TABLE_SCHEMA = DATABASE() AND s.TABLE_NAME = 'tpl_change_log'
                    AND s.INDEX_NAME = 'idx_action');
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.2__alter_tpl_transfer.sql 期望=origin_owner_id 1/action>=32/idx_transfer_batch 1/idx_action 1/cols=transfer_batch_no,transfer_status|action,created_at 实测=',
              @km_col, '/', COALESCE(@km_len, -1), '/', @km_idx, '/', @km_idx2, '/',
              COALESCE(@km_cols1, '<null>'), '|', COALESCE(@km_cols2, '<null>')) AS km_diag;
CALL km_assert(@km_col = 1 AND @km_len >= 32 AND @km_idx = 1 AND @km_idx2 = 1
                 AND @km_cols1 = 'transfer_batch_no,transfer_status'
                 AND @km_cols2 = 'action,created_at',
  'KM_MIGRATE_ABORT: V2.1.2__alter_tpl_transfer.sql artifact missing (cols/idx/idx columns)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.2__alter_tpl_transfer.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- --------------------------------------------------------------- 10 / 10 ----
-- V2.1.2__seed_defaults.sql：退役三键清零 + 硬闸开关默认 FALSE + 全局配置仍 31
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.2__seed_defaults.sql;
SET @km_n := (SELECT COUNT(*) FROM sys_config
               WHERE config_key IN ('CFG_RETURN_N','CFG_TOUCH_DEBOUNCE_MIN','CFG_RETURN_LIMIT_MONTH'));
SET @km_gate := (SELECT COUNT(*) FROM sys_config
                  WHERE config_key = 'CFG_FOLLOWUP_HARD_GATE_ENABLED' AND scope = 'GLOBAL' AND scope_id = 0
                    AND config_value = 'FALSE');
SET @km_cfg := (SELECT COUNT(*) FROM sys_config WHERE scope = 'GLOBAL' AND scope_id = 0);
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.2__seed_defaults.sql 期望=退役键0/硬闸FALSE/GLOBAL=31 实测=',
              @km_n, '/', @km_gate, '/', @km_cfg) AS km_diag;
CALL km_assert(@km_n = 0 AND @km_gate = 1 AND @km_cfg = 31,
  'KM_MIGRATE_ABORT: V2.1.2__seed_defaults.sql artifact missing (retired keys / gate)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.2__seed_defaults.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- --------------------------------------------------------------- 11 / 11 ----
-- V2.1.3__customer_company_profile.sql：customer 工商档案 4 列在位（企查查模板）
SET @km_t := NOW(3);
SOURCE /docker-entrypoint-initdb.d-migrations/V2.1.3__customer_company_profile.sql;
SET @km_n := (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = DATABASE() AND table_name = 'customer'
                 AND column_name IN ('establish_date','registered_address',
                                     'registered_zip','more_phones'));
SELECT CONCAT('[KM_MIGRATE_CHECK] V2.1.3__customer_company_profile.sql 期望=4列 实测=',
              @km_n) AS km_diag;
CALL km_assert(@km_n = 4,
  'KM_MIGRATE_ABORT: V2.1.3__customer_company_profile.sql artifact missing (expect 4 columns)');
INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
VALUES ('V2.1.3__customer_company_profile.sql', 'FORWARD', 'DONE', 1, @km_t, NOW(3))
ON DUPLICATE KEY UPDATE exec_no = exec_no + 1, started_at = VALUES(started_at),
                        finished_at = NOW(3), status = 'DONE', error_msg = NULL;

-- =============================================================================
-- 【4】收尾全局断言（C5）：7 项全部通过才输出 KM_MIGRATE_OK
--     ① 36 张业务表 + 台账表逐名命中 = 37
--     ② 台账 DONE 行 = 12（1 BASELINE + 11 FORWARD）
--     ③ sys_config 全局行 = 31
--     ④ tpl_template 总行 = 3
--     ⑤ 迁移快照行 = 3
--     ⑥ 物理外键 = 0
--     ⑦ 只读触发器 trg_perf_rule_valid_seconds_readonly 存在
-- =============================================================================
SET @km_n := (SELECT COUNT(*) FROM information_schema.tables
               WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
                 AND table_name IN (
                   -- V1.0 基线（7）
                   'sys_user','customer','task','verification_record','tpl_template',
                   'sys_notification','sys_operation_log',
                   -- V2.1 新增（24）
                   'sys_config','threshold_config','threshold_change_log','call_token_ledger',
                   'call_session','call_review','unclaimed_call','customer_invalid_touch',
                   'pool_return_record','pool_cooldown','manual_ticket','customer_ownership_log',
                   'customer_system_tag','tag_dictionary','customer_biz_tag','follow_up',
                   'performance_rule','performance_result','performance_recalc_log',
                   'performance_adjustment','export_request','export_task','export_audit',
                   'dashboard_daily_snapshot',
                   -- V2.1.1 模板模块新增（5）
                   'tpl_attachment','tpl_favorite','tpl_change_log','tpl_private_access_grant',
                   'tpl_template_migration_snapshot',
                   -- 迁移编排设施（1）
                   'km_schema_migration'));
SET @km_ledger := (SELECT COUNT(*) FROM km_schema_migration WHERE status = 'DONE');
SET @km_cfg := (SELECT COUNT(*) FROM sys_config WHERE scope = 'GLOBAL' AND scope_id = 0);
SET @km_tpl := (SELECT COUNT(*) FROM tpl_template);
SET @km_snap := (SELECT COUNT(*) FROM tpl_template_migration_snapshot
                  WHERE batch_no = 'TPL-V1-MIG-20261112-001');
SET @km_fk := (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
                WHERE CONSTRAINT_SCHEMA = DATABASE());
SET @km_trg := (SELECT COUNT(*) FROM information_schema.triggers
                 WHERE TRIGGER_SCHEMA = DATABASE()
                   AND TRIGGER_NAME = 'trg_perf_rule_valid_seconds_readonly');
SELECT CONCAT('[KM_MIGRATE_CHECK] 收尾断言 期望=表37/台账12/配置31/模板3/快照3/外键0/触发器1 实测=',
              @km_n, '/', @km_ledger, '/', @km_cfg, '/', @km_tpl, '/',
              @km_snap, '/', @km_fk, '/', @km_trg) AS km_diag;
CALL km_assert(@km_n = 37,
  'KM_MIGRATE_ABORT: final assertion failed (36 business tables + ledger = 37)');
CALL km_assert(@km_ledger = 12,
  'KM_MIGRATE_ABORT: final assertion failed (ledger DONE rows = 12)');
CALL km_assert(@km_cfg = 31,
  'KM_MIGRATE_ABORT: final assertion failed (sys_config global rows = 31)');
CALL km_assert(@km_tpl = 3,
  'KM_MIGRATE_ABORT: final assertion failed (tpl_template rows = 3)');
CALL km_assert(@km_snap = 3,
  'KM_MIGRATE_ABORT: final assertion failed (migration snapshot rows = 3)');
CALL km_assert(@km_fk = 0,
  'KM_MIGRATE_ABORT: final assertion failed (physical foreign keys must be 0)');
CALL km_assert(@km_trg = 1,
  'KM_MIGRATE_ABORT: final assertion failed (readonly trigger missing)');

SELECT 'KM_MIGRATE_OK: V2.1 migration chain complete (36 business tables + ledger 12 rows)' AS km_result;
