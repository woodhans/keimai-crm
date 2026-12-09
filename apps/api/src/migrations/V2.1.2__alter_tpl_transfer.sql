-- =============================================================================
-- V2.1.2__alter_tpl_transfer.sql
-- R-D：离职私有模板移交留痕与二次确认字段、tpl_change_log action 枚举扩展。
-- 执行顺序 10 / 11。
--
-- 设计要点：
--   * 复用 tpl_template.version 乐观锁 + DTO confirmToken 做二次确认，不新增独立表；
--   * 移交 / 指派 / 公开均不删除任何模板与附件（tpl_attachment 元数据与对象零删除），
--     仅刷新 owner_snapshot / scope_snapshot；
--   * 全量留痕：sys_operation_log + tpl_change_log 双写，
--     并发事件 template.ownership_transferred 走既有 WS 扇出，零轮询；
--   * 指派给 SUPERVISOR 时仍归其个人私有域（PRIVATE），不进公共库、不穿透所辖。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【1】R-D 追加留痕 / 二次确认字段（全部 ADD COLUMN ... DEFAULT）
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_template
  ADD COLUMN origin_owner_id BIGINT DEFAULT NULL
    COMMENT 'R-D 原归属人 sys_user.id，移交后长期保留用于留痕',
  ADD COLUMN assignee_role VARCHAR(16) DEFAULT NULL
    COMMENT 'R-D 接收人角色 SALES / SUPERVISOR；SUPERVISOR 仍归个人私有域',
  ADD COLUMN confirm_token_digest CHAR(64) DEFAULT NULL
    COMMENT 'R-D 二次确认令牌摘要，仅存摘要不存令牌原文',
  ADD COLUMN transfer_reason VARCHAR(512) DEFAULT NULL
    COMMENT 'R-D 移交/指派/公开原因，二次确认时必填',
  ADD COLUMN transfer_batch_no VARCHAR(32) DEFAULT NULL
    COMMENT 'R-D 移交批次号，幂等守卫',
  ADD COLUMN assigned_at DATETIME(3) DEFAULT NULL
    COMMENT 'R-D 指派完成时刻';

ALTER TABLE tpl_template
  ADD KEY idx_transfer_batch (transfer_batch_no, transfer_status),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【2】transfer_status 语义定稿（R-D / 排期 §2）
--     NONE 本人持有 -> PENDING_ADMIN -> ADMIN_CUSTODY 代管 -> ASSIGNED 已指派。
--     公开为 PUBLIC 时不进入 ASSIGNED，由 scope 与 is_system_default=0 表达。
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_template
  MODIFY COLUMN transfer_status VARCHAR(20) NOT NULL DEFAULT 'NONE'
    COMMENT 'R-D 移交状态：NONE / PENDING_ADMIN / ADMIN_CUSTODY / ASSIGNED';

-- -----------------------------------------------------------------------------
-- 【3】tpl_change_log.action 扩三项：OWNERSHIP_TRANSFER / ASSIGN / PUBLISH
--     枚举唯一来源仍为 packages/shared/src/enums/template.enum.ts，
--     此处只放宽列长并同步注释语义，不建物理约束、不改既有行。
-- -----------------------------------------------------------------------------
ALTER TABLE tpl_change_log
  MODIFY COLUMN action VARCHAR(32) NOT NULL
    COMMENT 'CREATE / UPDATE / ENABLE / DISABLE / FORCE_OFFLINE / SET_DEFAULT / ARCHIVE / ATTACH_ADD / ATTACH_REMOVE / MIGRATE / ROLLBACK / OWNERSHIP_TRANSFER / ASSIGN / PUBLISH';

ALTER TABLE tpl_change_log
  ADD KEY idx_action (action, created_at),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【4】account.disabled 新增消费者约定（落在事件目录与业务模块，不在 DDL 中建表）
--     私有模板移交 ADMIN 代管，事件名 template.ownership_transferred；
--     模板事件白名单仅 template.changed 与 template.ownership_transferred 两个。
-- -----------------------------------------------------------------------------

-- 脚本结束。
