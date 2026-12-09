-- =============================================================================
-- V2.1__alter_v1_tables.sql
-- KeiMai CRM V2.1 对 V1.0 既有表的增量变更。执行顺序 2 / 11。
--
-- 兼容总原则：全部新列使用 ADD COLUMN ... DEFAULT（可为 DEFAULT NULL）；
-- 零删列、零改既有判定逻辑、零回填；零物理外键；大表加索引标注
-- ALGORITHM=INPLACE, LOCK=NONE，低峰执行。
--
-- ★ 明确零 ALTER 的表（V1.0 链路不回退的硬声明）：
--   verification_record —— 三态判定与 72h 超时扫描全部不改；
--   task                 —— 分配 / 确认 / 回收判定全部不改；
--   本脚本中不存在针对这两张表的任何 ALTER 语句。
--   tpl_template 由 CH-13 的 V2.1.1__alter_tpl_template.sql 单独处理。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【1】sys_user：三级角色 + 主管归属
-- MODIFY 仅放宽注释语义，列类型与 V1.0 完全一致（VARCHAR(16)），不改变任何存量值；
-- ADMIN / SALES 原样保留，SUPERVISOR 只增不减，权限超集由 Guard 保证。
-- -----------------------------------------------------------------------------
ALTER TABLE sys_user
  MODIFY COLUMN role VARCHAR(16) NOT NULL
    COMMENT 'ADMIN / SUPERVISOR / SALES（V2.1 扩枚举；V1.0 值原样保留，权限不回退）';

ALTER TABLE sys_user
  ADD COLUMN supervisor_id BIGINT DEFAULT NULL
    COMMENT '所属业务主管 sys_user.id（SALES 必填，SUPERVISOR/ADMIN 为 NULL）',
  ADD COLUMN dept_id BIGINT DEFAULT NULL
    COMMENT '部门 id，DataScope 所辖范围过滤用；V1.0 dept 字符串保留不动',
  ADD COLUMN min_app_version VARCHAR(16) DEFAULT NULL
    COMMENT '设备侧最低版本预留；全局以 CFG_MIN_APP_VERSION 为准';

ALTER TABLE sys_user
  ADD KEY idx_supervisor (supervisor_id),
  ADD KEY idx_role_status (role, status),
  ADD KEY idx_dept (dept_id),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【2】customer：归属 / 独立公共池状态 / 阈值只读缓存 / 回流轨迹 / 跟进
-- owner_id 在 V1.0 已存在，此处仅扩注释，不重复 ADD、不改类型。
-- pool_status 是独立字段，不覆写 V1.0 的 customer.status。
-- effective_threshold_sec 为只读缓存，由 threshold_config 单向同步，禁止直接编辑。
-- -----------------------------------------------------------------------------
ALTER TABLE customer
  MODIFY COLUMN owner_id BIGINT DEFAULT NULL
    COMMENT '归属业务员；NULL=公共池（V2.1；V1.0 语义不变）';

ALTER TABLE customer
  ADD COLUMN pool_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    COMMENT '独立公共池状态：PENDING(从未分配)/POOL/RETURNED/ASSIGNED/MANUAL/ARCHIVED/FROZEN',
  ADD COLUMN pool_return_seq INT NOT NULL DEFAULT 0
    COMMENT '累计回流次数，仅作轨迹序号，不作拦截判断',
  ADD COLUMN month_return_count INT NOT NULL DEFAULT 0
    COMMENT '本月回流次数（R-B 后不再触发任何升级）',
  ADD COLUMN month_return_month CHAR(7) DEFAULT NULL
    COMMENT '月内计数所属月，跨月自动归零',
  ADD COLUMN last_returned_at DATETIME(3) DEFAULT NULL
    COMMENT '最近回流时间',
  ADD COLUMN last_return_reason_code VARCHAR(32) DEFAULT NULL
    COMMENT '最近回流原因码',
  ADD COLUMN last_return_from_sales_id BIGINT DEFAULT NULL
    COMMENT '最近回流来源业务员',
  ADD COLUMN last_system_tag_id BIGINT DEFAULT NULL
    COMMENT '最近系统标签，公共池卡片置顶展示',
  ADD COLUMN effective_threshold_sec INT DEFAULT NULL
    COMMENT '只读缓存：由 threshold_config 单向同步，供拨打前展示；不是配置入口',
  ADD COLUMN effective_threshold_level VARCHAR(4) DEFAULT NULL
    COMMENT '只读缓存级别 L3 / L2 / L1',
  ADD COLUMN threshold_synced_at DATETIME(3) DEFAULT NULL
    COMMENT '只读缓存同步时刻',
  ADD COLUMN cumulative_valid_calls INT NOT NULL DEFAULT 0
    COMMENT '累计有效通话数，导出字段',
  ADD COLUMN last_follow_at DATETIME(3) DEFAULT NULL
    COMMENT '最近跟进时间',
  ADD COLUMN never_assigned_flag TINYINT NOT NULL DEFAULT 1
    COMMENT '1=从未被分配；首次 CLAIM/ASSIGN 置 0',
  ADD COLUMN invalid_touch_count INT NOT NULL DEFAULT 0
    COMMENT '历史兼容缓存；R-B 后停止计数写入',
  ADD COLUMN last_invalid_touch_at DATETIME(3) DEFAULT NULL
    COMMENT '最近一次无效触达时刻，仅留痕',
  ADD COLUMN relation_reason_code VARCHAR(32) DEFAULT NULL
    COMMENT 'P2-04 预留：最近回流原因码关联，本迭代恒 NULL、不参与任何判定与导出',
  ADD COLUMN relation_tag_ids JSON DEFAULT NULL
    COMMENT 'P2-04 预留：业务标签 id 集合，本迭代恒 NULL、不参与取值/导出/看板',
  ADD COLUMN version INT NOT NULL DEFAULT 0
    COMMENT '乐观锁，抢领原子条件更新用';

ALTER TABLE customer
  ADD KEY idx_pool_status (pool_status, pool_return_seq),
  ADD KEY idx_owner_version (owner_id, version),
  ADD KEY idx_return_reason (last_return_reason_code, last_returned_at),
  ADD KEY idx_threshold_sync (effective_threshold_level, threshold_synced_at),
  ADD KEY idx_last_follow (last_follow_at),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【3】sys_operation_log：扩展检索维度（V1.0 主体结构不动）
-- -----------------------------------------------------------------------------
ALTER TABLE sys_operation_log
  ADD COLUMN biz_type VARCHAR(32) DEFAULT NULL
    COMMENT 'THRESHOLD / RULE / TAG / SETTLEMENT / EXPORT / RETURN / REVIEW / TEMPLATE',
  ADD COLUMN biz_id BIGINT DEFAULT NULL
    COMMENT '关联业务 id';

ALTER TABLE sys_operation_log
  ADD KEY idx_biz (biz_type, biz_id, created_at),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【4】sys_notification：结构零改动，仅扩 type 枚举语义与长度
-- -----------------------------------------------------------------------------
ALTER TABLE sys_notification
  MODIFY COLUMN type VARCHAR(40) NOT NULL
    COMMENT 'V1.0 类型 + V2.1 新增：POOL_RETURN / FOLLOW_UP_REMIND / DAILY_TARGET_REMIND / CALL_REVIEW_PENDING / SETTLEMENT_CREATED / EXPORT_APPROVED / UNCLAIMED_TIMEOUT';

-- -----------------------------------------------------------------------------
-- 【5】零 ALTER 声明（供静态审查核对）
--   verification_record : 三态 / 超时 / 上报判定零改动
--   task                : 分配 / 确认 / 回收判定零改动
--   customer.phone_enc / phone_hash / phone_mask / wechat_id / remark : 加密脱敏体系零改动
-- -----------------------------------------------------------------------------

-- 脚本结束。
