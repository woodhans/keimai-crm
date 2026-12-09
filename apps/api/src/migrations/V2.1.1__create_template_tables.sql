-- =============================================================================
-- V2.1.1__create_template_tables.sql
-- 话术模板模块 5 张新表（设计 §15.1.2 ~ §15.1.6）。执行顺序 5 / 11。
--
-- R-F 硬约束：本脚本不创建任何浏览行为表、事件或埋点；
--             tpl_favorite 仅 (user_id, template_id, created_at) 三列。
-- 只读访问不写业务表、不发事件、不进看板；留痕只在 sys_operation_log
-- 与 tpl_change_log 两处（均为写操作审计）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 1. tpl_attachment：附件元数据 + magic number 校验结果 + 内网对象键
-- -----------------------------------------------------------------------------
CREATE TABLE tpl_attachment (
  id                    BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  template_id           BIGINT      NOT NULL COMMENT '所属模板 id（逻辑关联，无物理外键）',
  file_name             VARCHAR(255) NOT NULL COMMENT '原始文件名，逐字存储：不插值、不改写、不重命名展示',
  file_ext              VARCHAR(16)  NOT NULL COMMENT '小写扩展名，不含点',
  mime_type             VARCHAR(128) NOT NULL COMMENT '服务端按文件头判定，不信任客户端 Content-Type',
  file_size             BIGINT       NOT NULL COMMENT '字节数；普通单文件不超 20MB，音视频不超 100MB',
  category              VARCHAR(16)  NOT NULL COMMENT 'DOC / IMAGE / AUDIO_VIDEO / PRESENTATION',
  magic_number          CHAR(16)     NOT NULL COMMENT '探测到的文件头 hex（前 8 字节）',
  magic_number_verified TINYINT      NOT NULL DEFAULT 0 COMMENT '1=文件头校验通过；0=拒绝落库且不生成对象',
  magic_checked_at      DATETIME(3)  NOT NULL COMMENT '文件头校验时刻',
  checksum              CHAR(64)     NOT NULL COMMENT 'SHA256(文件二进制)，用于去重与完整性校验',
  minio_bucket          VARCHAR(64)  NOT NULL DEFAULT 'keimai-template' COMMENT '独立内网 bucket，不出公网',
  object_key            VARCHAR(512) NOT NULL COMMENT '服务端重命名后的对象键；禁止下发前端与导出',
  scope_snapshot        VARCHAR(16)  NOT NULL COMMENT '继承模板 scope（PUBLIC/PRIVATE）；签发 URL 时二次校验',
  owner_snapshot        BIGINT       DEFAULT NULL COMMENT 'PRIVATE 时记录 owner_id；指派后随新归属刷新',
  status                VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE / DELETED',
  deleted_at            DATETIME(3)  DEFAULT NULL COMMENT '逻辑删除时刻',
  uploaded_by           BIGINT       NOT NULL COMMENT '上传人',
  created_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_object (object_key),
  KEY idx_template_status (template_id, status),
  KEY idx_magic (magic_number_verified, created_at),
  KEY idx_cleanup (status, deleted_at),
  KEY idx_uploader (uploaded_by, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='话术模板附件元数据（文件头校验 + 内网对象键；不含二进制）';

-- -----------------------------------------------------------------------------
-- 2. tpl_favorite：收藏，仅三列（R-F）
--    PRIMARY KEY 同时承担收藏/取消收藏幂等约束，不设代理主键、不记录任何浏览行为。
-- -----------------------------------------------------------------------------
CREATE TABLE tpl_favorite (
  user_id     BIGINT      NOT NULL COMMENT '仅本人维度；不公开、不被主管查看、不进看板',
  template_id BIGINT      NOT NULL COMMENT '模板 id',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '收藏时刻',
  PRIMARY KEY (user_id, template_id),
  KEY idx_user_time (user_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='模板收藏（仅本人；仅三列；不做浏览行为追踪）';

-- -----------------------------------------------------------------------------
-- 3. tpl_change_log：公共模板变更历史时间线（不可删）
--    action 枚举在 V2.1.2__alter_tpl_transfer.sql 中扩 OWNERSHIP_TRANSFER / ASSIGN / PUBLISH。
-- -----------------------------------------------------------------------------
CREATE TABLE tpl_change_log (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  template_id    BIGINT      NOT NULL COMMENT '模板 id',
  action         VARCHAR(24) NOT NULL COMMENT 'CREATE / UPDATE / ENABLE / DISABLE / FORCE_OFFLINE / SET_DEFAULT / ARCHIVE / ATTACH_ADD / ATTACH_REMOVE / MIGRATE / ROLLBACK',
  before_snapshot JSON       DEFAULT NULL COMMENT '变更前整行快照（含正文原文）',
  after_snapshot  JSON       NOT NULL COMMENT '变更后整行快照（含正文原文）',
  diff           JSON        DEFAULT NULL COMMENT '结构化前后值 diff',
  operator_id    BIGINT      NOT NULL COMMENT '操作人',
  operator_role  VARCHAR(16) NOT NULL COMMENT '操作人角色',
  change_reason  VARCHAR(512) DEFAULT NULL COMMENT '停用/强制下架/设默认时必填',
  source_ip      VARCHAR(45) DEFAULT NULL COMMENT '来源 IP',
  device_info    VARCHAR(256) DEFAULT NULL COMMENT '设备信息',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  KEY idx_template_time (template_id, created_at DESC),
  KEY idx_operator (operator_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='公共模板变更历史时间线（不可删除；与 sys_operation_log 双写）';

-- -----------------------------------------------------------------------------
-- 4. tpl_private_access_grant：私有模板两种例外，默认关闭
-- -----------------------------------------------------------------------------
CREATE TABLE tpl_private_access_grant (
  id          BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  template_id BIGINT      NOT NULL COMMENT '模板 id',
  owner_id    BIGINT      NOT NULL COMMENT '私有模板本人',
  grantee_id  BIGINT      NOT NULL COMMENT '被授权 / 被审计查看人',
  grant_type  VARCHAR(20) NOT NULL COMMENT 'OWNER_SHARE（可撤回） / ADMIN_AUDIT（事由必填+二次确认+只读）',
  audit_reason VARCHAR(512) DEFAULT NULL COMMENT '合规审计事由',
  status      VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE / REVOKED / EXPIRED',
  expires_at  DATETIME(3) NOT NULL COMMENT '到期时刻；合规审计默认 +10 分钟',
  granted_by  BIGINT      NOT NULL COMMENT '授权人',
  revoked_at  DATETIME(3) DEFAULT NULL COMMENT '撤回时刻',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_grant (template_id, grantee_id, grant_type, status),
  KEY idx_grantee (grantee_id, status, expires_at),
  KEY idx_expire (status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='私有模板隔离例外（默认关闭，首个迭代不交付）';

-- -----------------------------------------------------------------------------
-- 5. tpl_template_migration_snapshot：迁移前快照（不可删，回滚依据）
-- -----------------------------------------------------------------------------
CREATE TABLE tpl_template_migration_snapshot (
  id           BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  batch_no     VARCHAR(32) NOT NULL COMMENT '迁移批次号，幂等守卫',
  template_id  BIGINT      NOT NULL COMMENT '原 id（逐字保留）',
  type         VARCHAR(24) NOT NULL COMMENT '原 type（逐字保留）',
  content      TEXT        NOT NULL COMMENT '原正文全文快照（含原始变量占位符，逐字保留）',
  content_hash CHAR(64)    NOT NULL COMMENT 'SHA2(content,256)，迁移前后逐字一致性校验',
  updated_by   BIGINT      DEFAULT NULL COMMENT '原更新人（逐字保留）',
  updated_at   DATETIME(3) DEFAULT NULL COMMENT '原更新时间（逐字保留）',
  migrated_at  DATETIME(3) NOT NULL COMMENT '快照时刻',
  UNIQUE KEY uk_batch_template (batch_no, template_id),
  KEY idx_batch (batch_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='V1.0 存量模板迁移前快照（回滚依据；不可删除）';

-- 脚本结束。
