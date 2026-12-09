-- =============================================================================
-- V2.1.1__alter_tpl_template.sql
-- tpl_template 分层改造（CH-13 / R-52 / R-D）。执行顺序 4 / 11。
--
-- V1.0 原五列（id / type / content / updated_by / updated_at）一律不 MODIFY、
-- 不回填、不改写；全部新列使用 ADD COLUMN ... DEFAULT。
-- PARTITION 是 MySQL 8 保留字，落库列统一用反引号写作 `partition`；
-- 另外提供 partition_key 只读生成列镜像，供不需要反引号的查询与 ORM 使用。
--
-- 「每类全局唯一一条」的旧唯一索引在此废止：脚本按元数据定位并移除该唯一索引，
-- 不再在任何位置重新声明它。自此 type 退化为分类筛选维度，读写一律按 id 定位。
-- 唯一性改由「公共域每类恰 1 条 is_system_default=1」的生成列唯一索引保证。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【A】废止 V1.0「按 type 全局唯一」的旧唯一索引（元数据级 Instant DDL）
--     按 information_schema 定位，幂等：不存在时执行无害的 SELECT 1。
-- -----------------------------------------------------------------------------
SET @legacy_unique_idx := (
  SELECT s.INDEX_NAME
    FROM information_schema.STATISTICS s
   WHERE s.TABLE_SCHEMA = DATABASE()
     AND s.TABLE_NAME = 'tpl_template'
     AND s.COLUMN_NAME = 'type'
     AND s.NON_UNIQUE = 0
     AND s.INDEX_NAME <> 'PRIMARY'
   LIMIT 1
);

SET @ddl_stmt := IF(
  @legacy_unique_idx IS NULL,
  'SELECT 1',
  CONCAT('ALTER TABLE `tpl_template` DROP INDEX `', @legacy_unique_idx, '`')
);
PREPARE km_drop_legacy FROM @ddl_stmt;
EXECUTE km_drop_legacy;
DEALLOCATE PREPARE km_drop_legacy;

-- -----------------------------------------------------------------------------
-- 【B】分层 / 定位 / 状态 / 留痕 / 移交（全部 ADD COLUMN ... DEFAULT）
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_template
  ADD COLUMN scope VARCHAR(16) NOT NULL DEFAULT 'PRIVATE'
    COMMENT '归属层：PUBLIC 公共 / PRIVATE 私有；默认 PRIVATE 防误建公司资产',
  ADD COLUMN `partition` VARCHAR(16) NOT NULL DEFAULT 'GLOBAL'
    COMMENT '分区：GLOBAL 全局公共库 / DEPT 预留（本迭代仅启用 GLOBAL，写入 DEPT 返回 42212）',
  ADD COLUMN owner_id BIGINT DEFAULT NULL
    COMMENT 'PRIVATE 时归属本人 sys_user.id；PUBLIC 时恒 NULL',
  ADD COLUMN title VARCHAR(128) NOT NULL DEFAULT ''
    COMMENT '模板标题；V1.0 存量三条由迁移脚本按 type 回填',
  ADD COLUMN is_system_default TINYINT NOT NULL DEFAULT 0
    COMMENT '系统默认兜底行：仅 PUBLIC+GLOBAL 每类恰 1 条，不可停用/删除/转私有',
  ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'ENABLED'
    COMMENT 'DRAFT(预留) / ENABLED / DISABLED / ARCHIVED / DELETED(私有逻辑删除)',
  ADD COLUMN deleted_at DATETIME(3) DEFAULT NULL
    COMMENT '私有逻辑删除时间；保留 30 天后由服务端定时任务清理；公共模板恒 NULL',
  ADD COLUMN force_offline_reason VARCHAR(512) DEFAULT NULL
    COMMENT 'ADMIN 强制下架原因，二次确认时必填',
  ADD COLUMN force_offline_by BIGINT DEFAULT NULL
    COMMENT '强制下架操作人',
  ADD COLUMN force_offline_at DATETIME(3) DEFAULT NULL
    COMMENT '强制下架时刻',
  ADD COLUMN version INT NOT NULL DEFAULT 0
    COMMENT '乐观锁；并发编辑按最后写入生效 + 全程留痕',
  ADD COLUMN created_by BIGINT DEFAULT NULL
    COMMENT 'V1.0 存量三条由迁移脚本回填为原 updated_by',
  ADD COLUMN created_at DATETIME(3) DEFAULT NULL
    COMMENT 'V1.0 存量三条由迁移脚本回填为原 updated_at',
  ADD COLUMN relation_reason_code VARCHAR(32) DEFAULT NULL
    COMMENT 'P2-04 预留：回流原因码；本迭代恒 NULL、不写入/不展示/不参与取值',
  ADD COLUMN relation_tag_ids JSON DEFAULT NULL
    COMMENT 'P2-04 预留：业务标签字典 id 集合；本迭代恒 NULL、不进导出与看板',
  ADD COLUMN transfer_status VARCHAR(20) NOT NULL DEFAULT 'NONE'
    COMMENT 'R-D 移交状态：NONE / PENDING_ADMIN / ADMIN_CUSTODY / ASSIGNED',
  ADD COLUMN transferred_from BIGINT DEFAULT NULL
    COMMENT 'R-D 移交原归属人 sys_user.id，留痕用',
  ADD COLUMN transferred_at DATETIME(3) DEFAULT NULL
    COMMENT 'R-D 移交发生时刻',
  ADD COLUMN assigned_by BIGINT DEFAULT NULL
    COMMENT 'R-D 指派操作人（ADMIN）';

-- -----------------------------------------------------------------------------
-- 【C】partition_key：只读生成列镜像（不占存储，与 `partition` 恒等）
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_template
  ADD COLUMN partition_key VARCHAR(16)
    GENERATED ALWAYS AS (`partition`) VIRTUAL
    COMMENT '分区键只读镜像，与 `partition` 恒等；供不含保留字的查询与 ORM 使用';

ALTER TABLE tpl_template
  ADD KEY idx_scope_partition_type (scope, `partition`, type, status),
  ADD KEY idx_owner_status (owner_id, scope, status),
  ADD KEY idx_type_status_updated (type, status, updated_at DESC),
  ADD KEY idx_deleted_at (status, deleted_at),
  ADD KEY idx_title (title),
  ADD KEY idx_transfer (transfer_status, transferred_from),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【D】公共域每类恰 1 条系统默认兜底行的部分唯一索引
--     MySQL 8 无 WHERE 部分索引，采用 VIRTUAL 生成列 + UNIQUE KEY：
--     非默认行产出 NULL，NULL 不参与唯一性；同 type 第二条默认行产出相同非 NULL
--     值即被拒绝。生成列不占存储，属元数据级变更。
--     「至少 1 条」由迁移脚本 + 默认行禁止停用/删除 + set-default 单事务保证。
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_template
  ADD COLUMN sys_default_guard VARCHAR(40)
    GENERATED ALWAYS AS (
      CASE WHEN scope = 'PUBLIC'
                AND `partition` = 'GLOBAL'
                AND is_system_default = 1
                AND status <> 'DELETED'
           THEN CONCAT('SYSDEF#', type)
           ELSE NULL END
    ) VIRTUAL
    COMMENT '仅公共系统默认行产出 SYSDEF#{type}，其余恒 NULL；配合 uk_sys_default_per_type';

ALTER TABLE tpl_template
  ADD UNIQUE KEY uk_sys_default_per_type (sys_default_guard),
  ALGORITHM=INPLACE, LOCK=NONE;

-- 说明：本脚本中两处 ADD COLUMN 为生成列（无法带 DEFAULT），
--       对应设计 §15.1.1 唯一允许的元数据级例外；其余全部 ADD COLUMN ... DEFAULT。

-- 脚本结束。
