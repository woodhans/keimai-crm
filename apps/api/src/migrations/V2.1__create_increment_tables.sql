-- =============================================================================
-- V2.1__create_increment_tables.sql
-- KeiMai CRM V2.1 新增表。执行顺序 1 / 11（见 config/database.config.ts）。
--
-- 前置假设：目标库已存在 V1.0 基线表（技术文档 V1.0 第 8 章）。
-- 约定：主键 BIGINT AUTO_INCREMENT；时间 DATETIME(3) 墙钟 Asia/Shanghai；
--       金额 DECIMAL(12,2)；完成率 DECIMAL(20,10)；哈希 CHAR(64)；归属月 CHAR(7)；
--       零物理外键，仅 UNIQUE KEY / KEY，参照完整性由应用层事务保证；
--       InnoDB + utf8mb4_0900_ai_ci；全部 COMMENT 为中文。
--
-- R-B：customer_invalid_touch 仅留痕；manual_ticket 表保留但本迭代不产生记录；
--       pool_return_record.is_over_limit 恒 0；24h 冷却为唯一防刷机制。
-- R-F：本脚本不创建任何浏览行为表、事件或埋点。
-- V1.0 兼容：sys_operation_log 为既有表，此处不重复建表，仅在下一段说明索引补充位置。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 1. sys_config：全局可配参数（所有 CFG_* 默认值单一来源的落库位置）
-- -----------------------------------------------------------------------------
CREATE TABLE sys_config (
  id           BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  config_key   VARCHAR(64)  NOT NULL COMMENT '配置键，见 packages/shared/defaults.constant.ts 的 CFG_*',
  config_value VARCHAR(256) NOT NULL COMMENT '配置值（字符串，应用层按类型转换）',
  value_type   VARCHAR(16)  NOT NULL DEFAULT 'INT' COMMENT 'INT / DECIMAL / BOOL / STRING / JSON',
  scope        VARCHAR(16)  NOT NULL DEFAULT 'GLOBAL' COMMENT 'GLOBAL / DEPT / USER',
  scope_id     BIGINT       NOT NULL DEFAULT 0 COMMENT '作用域 id，GLOBAL 恒 0',
  description  VARCHAR(256) DEFAULT NULL COMMENT '配置说明',
  updated_by   BIGINT       DEFAULT NULL COMMENT '最近更新人',
  created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_cfg (config_key, scope, scope_id),
  KEY idx_key (config_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='全局可配参数（阈值/冷却/抢领/标签/令牌/导出/最低版本/绩效目标等）';

-- -----------------------------------------------------------------------------
-- 2. threshold_config：阈值三级唯一可编辑入口（L1 为代码常量，不入库）
-- -----------------------------------------------------------------------------
CREATE TABLE threshold_config (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  scope_type     VARCHAR(16) NOT NULL COMMENT 'GLOBAL(L2) / CUSTOMER(L3)',
  scope_id       BIGINT      NOT NULL DEFAULT 0 COMMENT 'GLOBAL 恒 0；CUSTOMER 为 customer_id',
  threshold_sec  INT         NOT NULL COMMENT '有效通话阈值秒，取值 1-600 整数',
  level_code     VARCHAR(4)  NOT NULL COMMENT 'L2 / L3（L1 不入库）',
  status         VARCHAR(16) NOT NULL DEFAULT 'ENABLED' COMMENT 'ENABLED / DISABLED，停用即回落下一级，禁止物理删除',
  effective_from DATETIME(3) NOT NULL COMMENT '提交即生效时刻，Asia/Shanghai，历史不回溯',
  set_by         BIGINT      NOT NULL COMMENT '设置人 sys_user.id',
  set_by_role    VARCHAR(16) NOT NULL COMMENT 'ADMIN / SUPERVISOR（SALES 禁止写入）',
  change_reason  VARCHAR(512) DEFAULT NULL COMMENT '变更原因',
  version        INT         NOT NULL DEFAULT 1 COMMENT '乐观锁，覆盖式更新',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_scope (scope_type, scope_id),
  KEY idx_level_status (level_code, status),
  KEY idx_effective (effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='有效通话阈值配置（唯一入口；L3>L2>L1；禁止物理删除）';

-- -----------------------------------------------------------------------------
-- 3. threshold_change_log：阈值变更审计（不可删，无状态/删除字段）
-- -----------------------------------------------------------------------------
CREATE TABLE threshold_change_log (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  config_id      BIGINT      NOT NULL COMMENT 'threshold_config.id',
  scope_type     VARCHAR(16) NOT NULL COMMENT 'GLOBAL / CUSTOMER',
  scope_id       BIGINT      NOT NULL DEFAULT 0 COMMENT 'L3 时为客户 id',
  action         VARCHAR(16) NOT NULL COMMENT 'CREATE / UPDATE / DISABLE / FORCE_OVERRIDE',
  before_value   INT         DEFAULT NULL COMMENT '变更前阈值秒，CREATE 时 NULL',
  after_value    INT         NOT NULL COMMENT '变更后阈值秒',
  before_status  VARCHAR(16) DEFAULT NULL COMMENT '变更前状态',
  after_status   VARCHAR(16) NOT NULL COMMENT '变更后状态',
  effective_from DATETIME(3) NOT NULL COMMENT '生效时刻',
  operator_id    BIGINT      NOT NULL COMMENT '操作人',
  operator_role  VARCHAR(16) NOT NULL COMMENT '操作人角色',
  change_reason  VARCHAR(512) DEFAULT NULL COMMENT '变更原因',
  source_ip      VARCHAR(45) DEFAULT NULL COMMENT '来源 IP',
  device_info    VARCHAR(256) DEFAULT NULL COMMENT '设备信息',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  UNIQUE KEY uk_change (config_id, effective_from, operator_id, action),
  KEY idx_scope_time (scope_type, scope_id, created_at),
  KEY idx_operator (operator_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='阈值变更审计（不可删除；同时写 sys_operation_log）';

-- -----------------------------------------------------------------------------
-- 4. call_token_ledger：callToken 服务端台账权威快照（不回溯判定的事实源）
--    active_expires_at = issued_at + 300s (CFG_TOKEN_TTL_SEC)
--    snapshot_retain_until = issued_at + 30d (CFG_TOKEN_SNAPSHOT_RETENTION_DAYS)
-- -----------------------------------------------------------------------------
CREATE TABLE call_token_ledger (
  id                     BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  call_token             VARCHAR(64) NOT NULL COMMENT '服务端签发的一次性令牌（随机 32B hex）',
  sales_id               BIGINT      NOT NULL COMMENT '业务员 id',
  customer_id            BIGINT      NOT NULL COMMENT '客户 id',
  phone_hash             CHAR(64)    NOT NULL COMMENT 'HMAC 盲索引，绑定号码，不存明文',
  sales_name_snapshot    VARCHAR(64) NOT NULL COMMENT '签发时业务员姓名快照（系统标签文案用）',
  threshold_snapshot_sec INT         NOT NULL COMMENT '签发时生效阈值数值（L3>L2>L1 求值结果）',
  threshold_level        VARCHAR(4)  NOT NULL COMMENT '签发时生效级别 L3 / L2 / L1',
  threshold_config_id    BIGINT      DEFAULT NULL COMMENT '命中的 threshold_config.id，L1 时 NULL',
  issued_at              DATETIME(3) NOT NULL COMMENT '签发时刻 Asia/Shanghai',
  active_expires_at      DATETIME(3) NOT NULL COMMENT 'issued_at + 300s，超过不可再发起拨号',
  snapshot_retain_until  DATETIME(3) NOT NULL COMMENT 'issued_at + 30 天，此后仅归档标记，不物理删除',
  status                 VARCHAR(16) NOT NULL DEFAULT 'ISSUED' COMMENT 'ISSUED / REPORTED / EXPIRED / REVOKED',
  used_at                DATETIME(3) DEFAULT NULL COMMENT '使用时刻',
  app_version            VARCHAR(16) DEFAULT NULL COMMENT '签发时 APP 版本，最低版本门禁',
  device_id              VARCHAR(64) DEFAULT NULL COMMENT '签发设备',
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_token (call_token),
  KEY idx_sales_issued (sales_id, issued_at),
  KEY idx_customer (customer_id),
  KEY idx_retain (snapshot_retain_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='callToken 台账与阈值快照（服务端权威；历史不回溯）';

-- -----------------------------------------------------------------------------
-- 5. call_session：通话会话，入账时一次性固化判定与阈值快照，永不重算
-- -----------------------------------------------------------------------------
CREATE TABLE call_session (
  id                      BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  call_token              VARCHAR(64) NOT NULL COMMENT '关联 call_token_ledger.call_token',
  customer_id             BIGINT      DEFAULT NULL COMMENT '呼入匹配不到客户时为 NULL，进待认领队列',
  sales_id                BIGINT      NOT NULL COMMENT '业务员 id',
  phone_hash              CHAR(64)    NOT NULL COMMENT 'HMAC 盲索引，不存明文',
  direction               VARCHAR(12) NOT NULL COMMENT 'OUTGOING / INCOMING / MISSED',
  dial_at                 DATETIME(3) NOT NULL COMMENT '通话实际发生时间，归属月/自然日唯一依据',
  call_date_ms            BIGINT      NOT NULL COMMENT '原始 DATE epoch 毫秒，dedup_key 输入之一',
  answer_at               DATETIME(3) DEFAULT NULL COMMENT '接通时刻',
  end_at                  DATETIME(3) DEFAULT NULL COMMENT '结束时刻',
  duration_sec            INT         NOT NULL DEFAULT 0 COMMENT '接通后时长秒，不含振铃，向下取整',
  is_valid                TINYINT     NOT NULL DEFAULT 0 COMMENT '入账时一次性计算并固化，此后永不重算',
  threshold_snapshot_sec  INT         NOT NULL COMMENT '固化的判定阈值数值，来自 token 台账',
  threshold_level         VARCHAR(4)  NOT NULL COMMENT '固化的阈值级别 L3 / L2 / L1',
  threshold_issued_at     DATETIME(3) NOT NULL COMMENT '固化的 token 签发时刻，申诉举证用',
  belong_month            CHAR(7)     NOT NULL COMMENT '归属月 YYYY-MM，按 dial_at 而非 reported_at',
  reason_code             VARCHAR(32) DEFAULT NULL COMMENT '回流/排除原因码，NULL 表示有效或未触发',
  queue_type              VARCHAR(20) NOT NULL DEFAULT 'NORMAL' COMMENT 'NORMAL / EXCLUDED / EXCEPTION / PENDING_CLAIM',
  data_source             VARCHAR(24) NOT NULL COMMENT 'CALLLOG_ANDROID / APP_TIMER_ANDROID / CDR（预留）',
  confidence              VARCHAR(8)  NOT NULL COMMENT 'HIGH / MEDIUM / LOW',
  review_status           VARCHAR(16) NOT NULL DEFAULT 'NONE' COMMENT 'NONE / PENDING / PASSED / REJECTED',
  reviewed_by             BIGINT      DEFAULT NULL COMMENT '复核人',
  reviewed_at             DATETIME(3) DEFAULT NULL COMMENT '复核时刻',
  is_counted_performance  TINYINT     NOT NULL DEFAULT 0 COMMENT '是否已计入有效通话与绩效；LOW 未复核恒为 0',
  ownership_valid         TINYINT     NOT NULL DEFAULT 1 COMMENT '通话发生时该业务员是否拥有该客户',
  phone_account_component VARCHAR(128) DEFAULT NULL COMMENT '区分多卡 / VoIP',
  dedup_key               CHAR(64)    NOT NULL COMMENT 'SHA256(salesId|phoneHash|callDateMs|durationSec)',
  checksum                CHAR(64)    NOT NULL COMMENT 'HMAC-SHA256 报文签名',
  reported_at             DATETIME(3) NOT NULL COMMENT '上报时刻，可能远晚于 dial_at（离线补传）',
  app_version             VARCHAR(16) DEFAULT NULL COMMENT '上报 APP 版本',
  device_id               VARCHAR(64) DEFAULT NULL COMMENT '上报设备',
  created_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_dedup (dedup_key),
  UNIQUE KEY uk_token (call_token),
  KEY idx_sales_month_valid (sales_id, belong_month, is_valid),
  KEY idx_sales_date (sales_id, dial_at),
  KEY idx_customer (customer_id),
  KEY idx_month_valid (belong_month, is_valid, is_counted_performance),
  KEY idx_review (review_status, confidence),
  KEY idx_reason (reason_code, dial_at),
  KEY idx_phone_hash (phone_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='通话会话与有效通话判定（阈值快照固化，历史不回溯）';

-- -----------------------------------------------------------------------------
-- 6. call_review：低置信度 / 异常通话人工复核队列（设计 §3.2.5）
-- -----------------------------------------------------------------------------
CREATE TABLE call_review (
  id                BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  call_session_id   BIGINT      NOT NULL COMMENT 'call_session.id',
  queue_reason      VARCHAR(32) NOT NULL COMMENT 'LOW_CONFIDENCE / CHECKSUM_CONFLICT / TIME_ANOMALY / DUP_SUSPECT',
  status            VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING / PASSED / REJECTED',
  before_confidence VARCHAR(8)  NOT NULL COMMENT '复核前置信度',
  after_confidence  VARCHAR(8)  DEFAULT NULL COMMENT '复核后置信度',
  before_is_valid   TINYINT     NOT NULL COMMENT '复核前是否有效',
  after_is_valid    TINYINT     DEFAULT NULL COMMENT '复核后是否有效',
  reviewer_id       BIGINT      DEFAULT NULL COMMENT '复核人',
  reviewer_role     VARCHAR(16) DEFAULT NULL COMMENT '复核人角色',
  review_note       VARCHAR(512) DEFAULT NULL COMMENT '复核备注',
  reviewed_at       DATETIME(3) DEFAULT NULL COMMENT '复核时刻',
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_call (call_session_id),
  KEY idx_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='低置信度复核队列（复核通过前不计有效通话与绩效）';

-- -----------------------------------------------------------------------------
-- 7. unclaimed_call：待认领通话（24h 内主管认领或作废）
-- -----------------------------------------------------------------------------
CREATE TABLE unclaimed_call (
  id                  BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  call_session_id     BIGINT      NOT NULL COMMENT 'call_session.id',
  phone_hash          CHAR(64)    NOT NULL COMMENT 'HMAC 盲索引，匹配不到 customer_id',
  dial_at             DATETIME(3) NOT NULL COMMENT '通话发生时刻',
  duration_sec        INT         NOT NULL COMMENT '接通后时长秒',
  direction           VARCHAR(12) NOT NULL DEFAULT 'INCOMING' COMMENT '呼入',
  status              VARCHAR(16) NOT NULL DEFAULT 'PENDING_CLAIM' COMMENT 'PENDING_CLAIM / CLAIMED / VOID',
  claimed_customer_id BIGINT      DEFAULT NULL COMMENT '认领到的客户 id',
  claimed_by          BIGINT      DEFAULT NULL COMMENT '认领主管',
  claimed_at          DATETIME(3) DEFAULT NULL COMMENT '认领时刻',
  expire_at           DATETIME(3) NOT NULL COMMENT 'dial_at + 24h，由定时任务作废',
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_call (call_session_id),
  KEY idx_status_expire (status, expire_at),
  KEY idx_phone (phone_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='待认领通话（不计绩效；24h 内认领或作废）';

-- -----------------------------------------------------------------------------
-- 8. customer_invalid_touch：R-B 后仅留痕，is_counted / seq_in_cycle 停止写入
-- -----------------------------------------------------------------------------
CREATE TABLE customer_invalid_touch (
  id              BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id     BIGINT      NOT NULL COMMENT '客户 id',
  sales_id        BIGINT      NOT NULL COMMENT '业务员 id',
  call_session_id BIGINT      NOT NULL COMMENT '来源通话',
  reason_code     VARCHAR(32) NOT NULL COMMENT '回流原因码（不含 VOICEMAIL_IVR / NETWORK_ERROR）',
  touched_at      DATETIME(3) NOT NULL COMMENT '按 dial_at 记录的发生时刻',
  is_counted      TINYINT     NOT NULL DEFAULT 1 COMMENT '历史兼容列；R-B 后停止写入，恒为默认值',
  merged_into_id  BIGINT      DEFAULT NULL COMMENT '历史兼容列；R-B 后停止写入，恒 NULL',
  seq_in_cycle    INT         NOT NULL DEFAULT 1 COMMENT '历史兼容列；R-B 后停止写入，恒为默认值',
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  UNIQUE KEY uk_call (call_session_id),
  KEY idx_cycle (customer_id, sales_id, touched_at),
  KEY idx_counted (customer_id, sales_id, is_counted, touched_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='无效触达轨迹（仅留痕，不再做次数判定；轨迹永久保留）';

-- -----------------------------------------------------------------------------
-- 9. pool_return_record：回流记录与轨迹，全量保留
-- -----------------------------------------------------------------------------
CREATE TABLE pool_return_record (
  id                        BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id               BIGINT      NOT NULL COMMENT '客户 id',
  pool_return_seq           INT         NOT NULL COMMENT '第几次回流，仅作轨迹序号',
  returned_at               DATETIME(3) NOT NULL COMMENT '回流时刻',
  return_reason_code        VARCHAR(32) NOT NULL COMMENT '回流原因码',
  return_reason_name        VARCHAR(64) NOT NULL COMMENT '原因名称（文案模板插值用）',
  return_from_sales_id      BIGINT      NOT NULL COMMENT '回流来源业务员',
  return_from_sales_name    VARCHAR(64) NOT NULL COMMENT '姓名快照（同名附工号后 4 位）',
  trigger_type              VARCHAR(24) NOT NULL DEFAULT 'INSTANT' COMMENT 'INSTANT 单次即回流 / TASK_RECLAIM / ACCOUNT_DISABLE / AUTO_N(历史兼容)',
  invalid_touch_count       INT         NOT NULL DEFAULT 0 COMMENT '触发时累计独立无效触达数（仅展示）',
  system_tag_id             BIGINT      NOT NULL COMMENT '生成的 customer_system_tag.id',
  system_tag_content        VARCHAR(256) NOT NULL COMMENT '文案快照',
  belong_month              CHAR(7)     NOT NULL COMMENT '归属月 YYYY-MM',
  month_return_count        INT         NOT NULL DEFAULT 0 COMMENT '本客户月内第几次回流（R-B 后不再触发任何升级）',
  is_over_limit             TINYINT     NOT NULL DEFAULT 0 COMMENT 'R-B 后恒 0；超限升级流程已废止',
  manual_ticket_id          BIGINT      DEFAULT NULL COMMENT '历史兼容列；本迭代恒 NULL',
  before_owner_id           BIGINT      NOT NULL COMMENT '回流前归属业务员',
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  UNIQUE KEY uk_seq (customer_id, pool_return_seq),
  KEY idx_customer_time (customer_id, returned_at DESC),
  KEY idx_month (belong_month, is_over_limit),
  KEY idx_sales (return_from_sales_id, returned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='客户回流记录与轨迹（单次即回流；全量历史不删不覆盖）';

-- -----------------------------------------------------------------------------
-- 10. pool_cooldown：24h 冷却，仅约束回流来源业务员（唯一防刷机制）
-- -----------------------------------------------------------------------------
CREATE TABLE pool_cooldown (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id    BIGINT      NOT NULL COMMENT '客户 id',
  sales_id       BIGINT      NOT NULL COMMENT '仅回流来源业务员',
  return_id      BIGINT      NOT NULL COMMENT 'pool_return_record.id',
  cooldown_from  DATETIME(3) NOT NULL COMMENT '冷却开始时刻',
  cooldown_until DATETIME(3) NOT NULL COMMENT '默认 +24h，可配 0-168h',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  UNIQUE KEY uk_customer_sales (customer_id, sales_id, return_id),
  KEY idx_expire (cooldown_until),
  KEY idx_lookup (customer_id, sales_id, cooldown_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='回流冷却期（仅约束来源业务员；抢领时查此表）';

-- -----------------------------------------------------------------------------
-- 11. manual_ticket：表保留但本迭代不产生新记录（P2 预留，R-B）
-- -----------------------------------------------------------------------------
CREATE TABLE manual_ticket (
  id           BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  ticket_type  VARCHAR(32)  NOT NULL COMMENT 'RETURN_LIMIT_EXCEED / UNCLAIMED_TIMEOUT / REVIEW_ESCALATION',
  customer_id  BIGINT       DEFAULT NULL COMMENT '客户 id',
  source_id    BIGINT       DEFAULT NULL COMMENT '来源业务 id',
  title        VARCHAR(128) NOT NULL COMMENT '工单标题',
  description  VARCHAR(1024) DEFAULT NULL COMMENT '工单描述',
  status       VARCHAR(16)  NOT NULL DEFAULT 'OPEN' COMMENT 'OPEN / PROCESSING / RESOLVED / CLOSED',
  assignee_id  BIGINT       DEFAULT NULL COMMENT '处理人',
  resolution   VARCHAR(32)  DEFAULT NULL COMMENT '处理结果',
  resolved_by  BIGINT       DEFAULT NULL COMMENT '解决人',
  resolved_at  DATETIME(3)  DEFAULT NULL COMMENT '解决时刻',
  created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_source (ticket_type, source_id),
  KEY idx_status (status, created_at),
  KEY idx_assignee (assignee_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='人工处理工单（本迭代不产生记录，保留作 P2 预留）';

-- -----------------------------------------------------------------------------
-- 12. customer_ownership_log：归属变更轨迹
-- -----------------------------------------------------------------------------
CREATE TABLE customer_ownership_log (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id   BIGINT      NOT NULL COMMENT '客户 id',
  action        VARCHAR(20) NOT NULL COMMENT 'CLAIM / ASSIGN / RECLAIM / POOL_RETURN / ACCOUNT_DISABLE',
  from_owner_id BIGINT      DEFAULT NULL COMMENT '变更前归属',
  to_owner_id   BIGINT      DEFAULT NULL COMMENT '变更后归属',
  operator_id   BIGINT      NOT NULL COMMENT '操作人',
  operator_role VARCHAR(16) NOT NULL COMMENT '操作人角色',
  source_id     BIGINT      DEFAULT NULL COMMENT '来源业务 id',
  remark        VARCHAR(256) DEFAULT NULL COMMENT '备注',
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  KEY idx_customer_time (customer_id, created_at DESC),
  KEY idx_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='客户归属变更轨迹（100 并发仅 1 条 CLAIM 成功）';

-- -----------------------------------------------------------------------------
-- 13. customer_system_tag：系统标签实例
--     ★ 结构级不可编辑删除：刻意不设 status / is_deleted / updated_* 字段
-- -----------------------------------------------------------------------------
CREATE TABLE customer_system_tag (
  id                      BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id             BIGINT      NOT NULL COMMENT '客户 id',
  tag_code                VARCHAR(32) NOT NULL COMMENT '内置枚举 RETURN_NOT_CONNECTED / RETURN_DURATION_SHORT / TASK_RECLAIM / ACCOUNT_DISABLE_RECLAIM',
  content                 VARCHAR(256) NOT NULL COMMENT '生成时固化的文案，不可编辑',
  reason_code             VARCHAR(32) DEFAULT NULL COMMENT '关联回流原因码',
  source_type             VARCHAR(20) NOT NULL COMMENT 'POOL_RETURN / TASK_RECLAIM / ACCOUNT_DISABLE',
  source_id               BIGINT      DEFAULT NULL COMMENT 'pool_return_record.id 等',
  source_call_session_id  BIGINT      DEFAULT NULL COMMENT '来源通话',
  source_sales_id         BIGINT      DEFAULT NULL COMMENT '原业务员',
  follow_up_status        VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING / FOLLOWED，有效通话后仅更新此状态',
  followed_at             DATETIME(3) DEFAULT NULL COMMENT '跟进时刻',
  created_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '生成时间，只读',
  UNIQUE KEY uk_source (source_type, source_id, tag_code),
  KEY idx_customer_time (customer_id, created_at DESC),
  KEY idx_reason (reason_code, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='系统标签实例（内置枚举·自动生成·结构级不可编辑删除·导出只读列）';

-- -----------------------------------------------------------------------------
-- 14. tag_dictionary / 15. customer_biz_tag：业务标签分层
-- -----------------------------------------------------------------------------
CREATE TABLE tag_dictionary (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  tag_name       VARCHAR(64) NOT NULL COMMENT '标签名称',
  category       VARCHAR(32) DEFAULT NULL COMMENT '分类',
  value_type     VARCHAR(16) NOT NULL DEFAULT 'NONE' COMMENT 'NONE / TEXT（带值标签）',
  value_required TINYINT     NOT NULL DEFAULT 0 COMMENT '带值标签的值是否必填',
  enabled        TINYINT     NOT NULL DEFAULT 1 COMMENT '停用后不可再被打，历史已打标签保留',
  is_deleted     TINYINT     NOT NULL DEFAULT 0 COMMENT '逻辑删除留痕，禁止物理删除',
  use_count      INT         NOT NULL DEFAULT 0 COMMENT '使用次数，展示用',
  created_by     BIGINT      NOT NULL COMMENT '创建人',
  deleted_by     BIGINT      DEFAULT NULL COMMENT '删除人',
  delete_reason  VARCHAR(512) DEFAULT NULL COMMENT '删除原因',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  deleted_at     DATETIME(3) DEFAULT NULL COMMENT '逻辑删除时刻',
  UNIQUE KEY uk_name_alive (tag_name, is_deleted),
  KEY idx_enabled (enabled, is_deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='业务标签字典（仅 ADMIN 维护；逻辑删除留痕）';

CREATE TABLE customer_biz_tag (
  id                    BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id           BIGINT      NOT NULL COMMENT '客户 id',
  tag_id                BIGINT      NOT NULL COMMENT 'tag_dictionary.id',
  tag_value             VARCHAR(256) DEFAULT NULL COMMENT '带值标签的值',
  source_follow_up_id   BIGINT      DEFAULT NULL COMMENT '来源跟进记录；NULL 表示后台代操作/历史',
  source_call_session_id BIGINT     DEFAULT NULL COMMENT '来源通话',
  status                VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE / REMOVED，逻辑移除留痕',
  created_by            BIGINT      NOT NULL COMMENT '创建人',
  removed_by            BIGINT      DEFAULT NULL COMMENT '移除人',
  remove_reason         VARCHAR(512) DEFAULT NULL COMMENT '移除原因',
  created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  removed_at            DATETIME(3) DEFAULT NULL COMMENT '移除时刻',
  UNIQUE KEY uk_instance (customer_id, tag_id, source_follow_up_id, status),
  KEY idx_customer_time (customer_id, created_at DESC),
  KEY idx_tag_status (tag_id, status),
  KEY idx_follow_up (source_follow_up_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='业务标签实例（多选不超 5·带值·跨沟通累积·移除留痕）';

-- -----------------------------------------------------------------------------
-- 16. follow_up：有效沟通跟进记录（R-E 强制：标签 >=1、小结 >=10 字、意向必填）
-- -----------------------------------------------------------------------------
CREATE TABLE follow_up (
  id                BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id       BIGINT      NOT NULL COMMENT '客户 id',
  call_session_id   BIGINT      NOT NULL COMMENT '关联触发本次登记的有效通话',
  sales_id          BIGINT      NOT NULL COMMENT '业务员 id',
  summary           VARCHAR(2048) NOT NULL COMMENT '沟通小结，必填且不少于 10 字',
  intention         VARCHAR(12) NOT NULL COMMENT 'HIGH / MID / LOW / NONE，必填',
  next_follow_at    DATETIME(3) DEFAULT NULL COMMENT '下次跟进时间，须不早于创建时刻',
  biz_tag_count     INT         NOT NULL DEFAULT 0 COMMENT '本次业务标签数，1-5',
  is_supplemented   TINYINT     NOT NULL DEFAULT 0 COMMENT '是否 24h 内补录',
  supplemented_at   DATETIME(3) DEFAULT NULL COMMENT '补录时刻',
  created_by        BIGINT      NOT NULL COMMENT '创建人',
  updated_by        BIGINT      DEFAULT NULL COMMENT '更新人',
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_call (call_session_id) COMMENT '一通有效通话仅一条跟进记录，天然幂等',
  KEY idx_customer_time (customer_id, created_at DESC),
  KEY idx_sales_date (sales_id, created_at),
  KEY idx_next (next_follow_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='有效沟通跟进记录（强制打标与小结；24h 补录提醒）';

-- -----------------------------------------------------------------------------
-- 17. performance_rule：绩效规则
--     valid_seconds 是月初由 L2 固化的只读基线快照，不是第二配置入口。
--     R-A 启用 USER 行（monthly_target / daily_target 可写），见执行顺序 9 的脚本。
-- -----------------------------------------------------------------------------
CREATE TABLE performance_rule (
  id                      BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  month                   CHAR(7)      NOT NULL COMMENT '生效月份 YYYY-MM',
  scope_type              VARCHAR(16)  NOT NULL DEFAULT 'GLOBAL' COMMENT 'GLOBAL / DEPT(本迭代不启用) / USER(R-A 启用)',
  scope_id                BIGINT       NOT NULL DEFAULT 0 COMMENT 'GLOBAL 恒 0；USER 为 sales_id',
  salary_amount           DECIMAL(12,2) NOT NULL DEFAULT 10000.00 COMMENT '月绩效工资（GLOBAL 单一值，USER 级不开放）',
  daily_target            INT          NOT NULL DEFAULT 30 COMMENT '日目标，仅展示/提醒/推导月目标，不参与结算公式',
  monthly_target          INT          NOT NULL DEFAULT 660 COMMENT '月目标；GLOBAL 默认 660，USER 级可显式设置',
  valid_seconds           INT          NOT NULL DEFAULT 30 COMMENT '只读基线：月初由 L2 固化，禁止作为配置入口',
  valid_seconds_source    VARCHAR(24)  NOT NULL DEFAULT 'L2_SNAPSHOT' COMMENT '恒为 L2_SNAPSHOT，防双写校验标记',
  valid_seconds_frozen_at DATETIME(3) DEFAULT NULL COMMENT '基线固化时刻',
  settle_mode             VARCHAR(16)  NOT NULL DEFAULT 'LINEAR' COMMENT 'LINEAR 强制叠加封顶；THRESHOLD / TIER 本迭代不启用',
  effective_from          DATE         NOT NULL COMMENT '生效日；月中修改默认次月 1 日',
  immediate_recalc        TINYINT      NOT NULL DEFAULT 0 COMMENT '是否显式勾选立即生效并重算当月 DRAFT',
  change_reason           VARCHAR(512) DEFAULT NULL COMMENT '立即生效时必填',
  version                 INT          NOT NULL DEFAULT 1 COMMENT '乐观锁',
  created_by              BIGINT       DEFAULT NULL COMMENT '创建人',
  created_at              DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at              DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_scope_version (month, scope_type, scope_id, version),
  KEY idx_effective (effective_from),
  KEY idx_month_scope (month, scope_type, scope_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='绩效规则（只读基线不可编辑；月中改默认次月生效；USER 作用域已启用）';

-- -----------------------------------------------------------------------------
-- 18. performance_result：月度结算，不可逆 + 多版本 + 高精度
--     completion_rate 使用 DECIMAL(20,10) 保存未截断原值，禁止低精度列。
-- -----------------------------------------------------------------------------
CREATE TABLE performance_result (
  id               BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  month            CHAR(7)       NOT NULL COMMENT '结算月 YYYY-MM',
  sales_id         BIGINT        NOT NULL COMMENT '业务员 id',
  version          INT           NOT NULL DEFAULT 1 COMMENT '新版本 DRAFT 递增；CONFIRMED/PAID 永不原地改数',
  is_current       TINYINT       NOT NULL DEFAULT 1 COMMENT '当前生效版本，同月同人仅一行',
  valid_calls      INT           NOT NULL DEFAULT 0 COMMENT '当月有效通话（去重、排除 IVR、LOW 未复核不计）',
  monthly_target   INT           NOT NULL DEFAULT 660 COMMENT '当月生效月目标 M_eff，结算唯一分母',
  completion_rate  DECIMAL(20,10) NOT NULL COMMENT 'MIN(valid_calls/monthly_target,1.00) 未截断原值',
  payable_amount   DECIMAL(12,2) NOT NULL COMMENT '10000 乘以原值后最后一步 ROUND_HALF_UP(2)',
  salary_amount    DECIMAL(12,2) NOT NULL COMMENT '计算所用月绩效工资快照',
  rule_snapshot    JSON          NOT NULL COMMENT '结算时规则快照（工资/目标/模式/只读基线）',
  calc_detail      JSON          DEFAULT NULL COMMENT '计算过程留痕（有效通话数、排除明细、精度原值）',
  status           VARCHAR(16)   NOT NULL DEFAULT 'DRAFT' COMMENT 'DRAFT -> CONFIRMED -> PAID 单向，禁止回退',
  resign_pending   TINYINT       NOT NULL DEFAULT 0 COMMENT '离职待核算',
  adjustment_note  VARCHAR(2048) DEFAULT NULL COMMENT '跨期补记调整项仅计入次月备注，不改金额',
  prev_version_id  BIGINT        DEFAULT NULL COMMENT '新版本指向的原版本，形成版本链',
  recalc_reason    VARCHAR(512)  DEFAULT NULL COMMENT '重算原因',
  confirmed_by     BIGINT        DEFAULT NULL COMMENT '确认人',
  confirmed_at     DATETIME(3)   DEFAULT NULL COMMENT '确认时刻',
  paid_by          BIGINT        DEFAULT NULL COMMENT '发放人',
  paid_at          DATETIME(3)   DEFAULT NULL COMMENT '发放时刻',
  voucher_no       VARCHAR(64)   DEFAULT NULL COMMENT '发放凭证号，PAID 必填',
  created_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_month_sales_version (month, sales_id, version),
  UNIQUE KEY uk_current (month, sales_id, is_current),
  KEY idx_status (status, month),
  KEY idx_sales_month (sales_id, month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='绩效月度结算（不可逆·多版本·高精度·快照锁定）';

-- -----------------------------------------------------------------------------
-- 19. performance_recalc_log / 20. performance_adjustment
-- -----------------------------------------------------------------------------
CREATE TABLE performance_recalc_log (
  id             BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  result_id      BIGINT      NOT NULL COMMENT 'performance_result.id',
  month          CHAR(7)     NOT NULL COMMENT '结算月',
  sales_id       BIGINT      NOT NULL COMMENT '业务员 id',
  trigger_type   VARCHAR(24) NOT NULL COMMENT 'RULE_IMMEDIATE / DISPUTE_NEW_DRAFT / MANUAL_RECALC',
  before_snapshot JSON       NOT NULL COMMENT '重算前：通话数/完成率/应发/规则快照',
  after_snapshot  JSON       NOT NULL COMMENT '重算后：同上',
  reason         VARCHAR(512) NOT NULL COMMENT '重算原因',
  operator_id    BIGINT      NOT NULL COMMENT '操作人',
  operator_role  VARCHAR(16) NOT NULL COMMENT '操作人角色',
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  KEY idx_result (result_id),
  KEY idx_month (month, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='结算重算前后快照（不可删除）';

CREATE TABLE performance_adjustment (
  id                     BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  source_call_session_id BIGINT      NOT NULL COMMENT '来源通话',
  source_month           CHAR(7)     NOT NULL COMMENT '通话实际归属月（已 CONFIRMED/PAID）',
  target_month           CHAR(7)     NOT NULL COMMENT '计入次月结算单备注',
  sales_id               BIGINT      NOT NULL COMMENT '业务员 id',
  adjustment_type        VARCHAR(24) NOT NULL COMMENT 'LATE_REPORT / REVIEW_PASSED_LATE / DISPUTE',
  description            VARCHAR(512) NOT NULL COMMENT '说明',
  amount_impact          DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '默认 0：仅备注，不改历史与次月金额',
  target_result_id       BIGINT      DEFAULT NULL COMMENT '目标结算单',
  status                 VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING / NOTED / DISPUTED',
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_source (source_call_session_id, target_month, adjustment_type),
  KEY idx_target (target_month, sales_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='补记调整项（跨期补传不重算已确认单，仅计入次月备注）';

-- -----------------------------------------------------------------------------
-- 21~23. 导出申请 / 异步任务 / 审计
-- -----------------------------------------------------------------------------
CREATE TABLE export_request (
  id                   BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  request_no           VARCHAR(32) NOT NULL COMMENT '审批单号，水印要素',
  applicant_id         BIGINT      NOT NULL COMMENT '申请人',
  applicant_role       VARCHAR(16) NOT NULL COMMENT '申请人角色',
  export_type          VARCHAR(24) NOT NULL COMMENT 'COMM_RECORD / CUSTOMER_PROFILE / DASHBOARD_SNAPSHOT',
  format               VARCHAR(8)  NOT NULL DEFAULT 'XLSX' COMMENT 'XLSX / CSV（UTF-8 BOM）',
  field_scope          JSON        NOT NULL COMMENT '字段白名单快照，命中禁用字段一律 42203',
  time_start           DATETIME(3) NOT NULL COMMENT '起始时间',
  time_end             DATETIME(3) NOT NULL COMMENT '结束时间，跨度不超 12 个月',
  purpose              VARCHAR(512) NOT NULL COMMENT '用途必填',
  status               VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING / APPROVED / REJECTED / VOID / EXPIRED',
  approver_id          BIGINT      DEFAULT NULL COMMENT '仅 ADMIN 审批',
  approved_at          DATETIME(3) DEFAULT NULL COMMENT '审批时刻',
  reject_reason        VARCHAR(512) DEFAULT NULL COMMENT '驳回原因',
  link_expire_at       DATETIME(3) DEFAULT NULL COMMENT '审批通过后 +24h 失效',
  frequency_exempted   TINYINT     NOT NULL DEFAULT 0 COMMENT '频次超限由 ADMIN 显式豁免并留痕',
  plain_export         TINYINT     NOT NULL DEFAULT 0 COMMENT '明文专项审批，默认关闭',
  data_scope_snapshot  JSON        DEFAULT NULL COMMENT '审批时角色数据范围快照',
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_request_no (request_no),
  KEY idx_applicant_date (applicant_id, created_at),
  KEY idx_status (status, created_at),
  KEY idx_expire (link_expire_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='导出申请与审批（必经 ADMIN 审批；链接 24h 失效）';

CREATE TABLE export_task (
  id                BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  request_id        BIGINT      NOT NULL COMMENT 'export_request.id',
  status            VARCHAR(16) NOT NULL DEFAULT 'QUEUED' COMMENT 'QUEUED / RUNNING / SUCCESS / FAILED / EXPIRED',
  row_count         INT         NOT NULL DEFAULT 0 COMMENT '单文件不超 10 万行，超限分片',
  shard_count       INT         NOT NULL DEFAULT 1 COMMENT '分片数',
  file_hash         CHAR(64)    DEFAULT NULL COMMENT 'SHA256 文件哈希',
  file_size         BIGINT      DEFAULT NULL COMMENT '文件字节数',
  minio_bucket      VARCHAR(64) DEFAULT NULL COMMENT '导出 bucket',
  minio_object_key  VARCHAR(512) DEFAULT NULL COMMENT '内网对象键，禁止下发前端与导出',
  watermark_info    JSON        DEFAULT NULL COMMENT '导出人账号+角色+时间+审批单号',
  error_msg         VARCHAR(1024) DEFAULT NULL COMMENT '错误信息',
  started_at        DATETIME(3) DEFAULT NULL COMMENT '开始时刻',
  finished_at       DATETIME(3) DEFAULT NULL COMMENT '完成时刻',
  expire_at         DATETIME(3) DEFAULT NULL COMMENT '链接与对象失效时刻',
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY uk_request (request_id),
  KEY idx_status (status, created_at),
  KEY idx_expire (expire_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='异步导出任务（Excel/CSV；文件 24h 生命周期；分片清单）';

CREATE TABLE export_audit (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  request_id    BIGINT      NOT NULL COMMENT 'export_request.id',
  task_id       BIGINT      DEFAULT NULL COMMENT 'export_task.id',
  action        VARCHAR(24) NOT NULL COMMENT 'APPLY / APPROVE / REJECT / GENERATE / DOWNLOAD / EXPIRE / VOID / EXEMPT',
  applicant_id  BIGINT      NOT NULL COMMENT '申请人',
  approver_id   BIGINT      DEFAULT NULL COMMENT '审批人',
  export_type   VARCHAR(24) NOT NULL COMMENT '导出类型',
  field_scope   JSON        DEFAULT NULL COMMENT '字段白名单快照',
  time_range    JSON        DEFAULT NULL COMMENT '时间范围',
  row_count     INT         DEFAULT NULL COMMENT '行数',
  file_hash     CHAR(64)    DEFAULT NULL COMMENT '文件哈希',
  download_ip   VARCHAR(45) DEFAULT NULL COMMENT '下载 IP',
  source_ip     VARCHAR(45) DEFAULT NULL COMMENT '来源 IP',
  remark        VARCHAR(512) DEFAULT NULL COMMENT '备注',
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '留痕时间',
  KEY idx_request (request_id, created_at),
  KEY idx_applicant (applicant_id, created_at),
  KEY idx_approver (approver_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='导出审计（不可删除；结构上无状态与删除字段）';

-- -----------------------------------------------------------------------------
-- 24. dashboard_daily_snapshot：每日看板 11 项指标
-- -----------------------------------------------------------------------------
CREATE TABLE dashboard_daily_snapshot (
  id                       BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  stat_date                DATE        NOT NULL COMMENT '自然日 Asia/Shanghai',
  scope_type               VARCHAR(16) NOT NULL COMMENT 'GLOBAL / DEPT / USER',
  scope_id                 BIGINT      NOT NULL DEFAULT 0 COMMENT '作用域 id',
  m01_new_customers        INT         NOT NULL DEFAULT 0 COMMENT '1 今日新增客户，按盲索引去重',
  m02_valid_calls          INT         NOT NULL DEFAULT 0 COMMENT '2 今日有效通话，含呼入，排除 IVR',
  m03_total_calls          INT         NOT NULL DEFAULT 0 COMMENT '3 今日总通话，排除 IVR 与网络异常',
  m04_connect_rate         DECIMAL(6,3) NOT NULL DEFAULT 0.000 COMMENT '4 接通率',
  m05_returned_customers   INT         NOT NULL DEFAULT 0 COMMENT '5 今日回流客户去重数',
  m06_biz_tag_new          INT         NOT NULL DEFAULT 0 COMMENT '6 今日新增业务标签实例数',
  m07_sales_ranking        JSON        DEFAULT NULL COMMENT '7 业务员有效通话 Top10',
  m08_perf_progress        JSON        DEFAULT NULL COMMENT '8 本月绩效完成率进度，分母为各人当月生效月目标',
  m09_pool_total           INT         NOT NULL DEFAULT 0 COMMENT '9a 公共池总数',
  m09_pool_returned        INT         NOT NULL DEFAULT 0 COMMENT '9b 其中回流客户数',
  m09_pool_never_assigned  INT         NOT NULL DEFAULT 0 COMMENT '9c 其中从未被分配数',
  m10_wechat_passed        INT         NOT NULL DEFAULT 0 COMMENT '10 今日 V1.0 好友验证通过去重数，只读引用',
  m11_follow_up_rate       DECIMAL(6,3) NOT NULL DEFAULT 0.000 COMMENT '11 今日跟进记录补录率',
  m11_pending_supplement   INT         NOT NULL DEFAULT 0 COMMENT '11 附：待补录数',
  detail                   JSON        DEFAULT NULL COMMENT '回流原因分布 / 标签分布 / 明细对账',
  snapshot_at              DATETIME(3) NOT NULL COMMENT '固化时刻 T+1 00:30',
  created_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  UNIQUE KEY uk_date_scope (stat_date, scope_type, scope_id),
  KEY idx_date (stat_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='每日看板快照（11 项指标；事件增量 + 每日 00:30 固化；零轮询）';

-- -----------------------------------------------------------------------------
-- V1.0 既有表 sys_operation_log：不重复 CREATE。
-- 其 biz_type / biz_id 列与 idx_biz 索引在 V2.1__alter_v1_tables.sql 中补充。
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 防双写第三层：只读基线触发器（设计 §3.7）。
-- 接口层 Zod 白名单 + 应用层强制覆盖 + 本触发器，三重防护。
-- 月初冻结任务在事务内 SET @km_rule_freeze=1 放行。
-- -----------------------------------------------------------------------------
DELIMITER $$
CREATE TRIGGER trg_perf_rule_valid_seconds_readonly
BEFORE UPDATE ON performance_rule
FOR EACH ROW
BEGIN
  IF NEW.valid_seconds <> OLD.valid_seconds
     AND COALESCE(@km_rule_freeze, 0) <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = '42208 valid_seconds is a read-only L2 baseline snapshot';
  END IF;
END$$
DELIMITER ;

-- 脚本结束。后续执行顺序见 config/database.config.ts 的 MIGRATION_EXECUTION_ORDER。
