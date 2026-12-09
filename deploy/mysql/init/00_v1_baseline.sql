-- =============================================================================
-- 00_v1_baseline.sql
-- KeiMai CRM V1.0 基线（执行顺序 0）。权威来源：docs/技术文档.md §8（KM-TDD-2025-001 第 8 章）。
-- 规格来源：docs/技术文档_增量V2.1.md §16.1（KM-TDD-2026-002 V2.1.3）。
--
-- ★ 本文件是 V1.0 基线 DDL 的唯一可执行真值来源；docs/技术文档.md §8 是其人类可读镜像。
--   两者由 §16.1.5 的字段级一致性检查点 + QA 断言（§16.4）双向校验，禁止各自漂移。
--
-- ★ Part 0 为「迁移编排设施」，不属于 V1.0 业务 schema，随 binlog 复制到从库，
--   是 §16.3 迁移完整性判据与 §16.2 从库追平判据的共同依据。
--
-- ★ 幂等：本文件可重复执行 N 次，结果恒等；**一律不 DROP TABLE**（§16.1.4）。
--
-- ★ 执行顺序：本文件位于 /docker-entrypoint-initdb.d 顶层，官方镜像按**文件名字母序**
--   执行顶层 *.sql，"00_" < "01_" → 本基线**天然先于** 01_keimai_migrations.sql。
--   绝对不可移入 migrations/ 子目录（子目录不被顶层 * 通配扫描）。
--
-- ★ 字符集 / 时区：全部表 utf8mb4 + utf8mb4_0900_ai_ci；会话 time_zone='+08:00'
--   （与 10 条 forward 脚本、docker-compose.yml 服务器级默认值、database.config.ts
--   的 charset 四处一致）。存储引擎全部 InnoDB；物理外键零（§10.9 第 8 条）。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- Part 0-1. 迁移台账（非 V1.0 业务对象）
--   约定：每个脚本在「后置断言通过」之后写一行 DONE；台账最后一条 DONE 即失败定位点。
--   预期行数 = 11 行（1 行 BASELINE + 10 行 FORWARD），见 §16.3.2。
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS km_schema_migration (
  id          BIGINT      PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  script_name VARCHAR(64) NOT NULL COMMENT '脚本文件名（含扩展名），唯一',
  phase       VARCHAR(16) NOT NULL DEFAULT 'FORWARD' COMMENT 'BASELINE / FORWARD',
  status      VARCHAR(16) NOT NULL DEFAULT 'DONE' COMMENT 'DONE / FAILED / RUNNING',
  exec_no     INT         NOT NULL DEFAULT 1 COMMENT '第几次执行',
  started_at  DATETIME(3) DEFAULT NULL COMMENT '开始时刻',
  finished_at DATETIME(3) DEFAULT NULL COMMENT '结束时刻',
  error_msg   VARCHAR(512) DEFAULT NULL COMMENT '失败原因（成功时恒 NULL）',
  UNIQUE KEY uk_script (script_name),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='迁移台账（V2.1.3 迁移编排设施·非 V1.0 业务对象）';

-- -----------------------------------------------------------------------------
-- Part 0-2. 断言辅助过程（非 V1.0 业务对象）
--   用法：CALL km_assert(<条件表达式>, '<失败消息>');
--   条件不为 1 时 SIGNAL SQLSTATE '45000'，mysql 客户端遇错即中止 → 整批 SOURCE 停止。
--   这是 §16.3 契约 C3「逐条后置断言」的实现载体。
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

-- -----------------------------------------------------------------------------
-- Part 1. V1.0 基线 7 张表（逐字对应 docs/技术文档.md §8）
--   全部 CREATE TABLE IF NOT EXISTS：重跑不丢存量数据（§16.1.4 明确不 DROP）。
-- -----------------------------------------------------------------------------

-- 1. 用户（V2.1 将在此表 ADD supervisor_id / dept_id / min_app_version，role 扩枚举）
CREATE TABLE IF NOT EXISTS sys_user (
  id          BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  name        VARCHAR(64)  NOT NULL COMMENT '姓名',
  account     VARCHAR(64)  NOT NULL COMMENT '登录账号',
  pwd_hash    VARCHAR(128) NOT NULL COMMENT 'argon2id 哈希',
  role        VARCHAR(16)  NOT NULL COMMENT 'ADMIN / SALES',
  dept        VARCHAR(64)  DEFAULT NULL COMMENT '部门（V1.0 字符串形态，V2.1 不动此列）',
  phone_enc   VARBINARY(256) DEFAULT NULL COMMENT '手机号 AES-256-GCM 密文（密钥托管 KMS）',
  status      TINYINT      NOT NULL DEFAULT 1 COMMENT '1=启用 / 0=禁用',
  created_at  DATETIME(3)  DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  updated_at  DATETIME(3)  DEFAULT NULL COMMENT '更新时间 Asia/Shanghai',
  UNIQUE KEY uk_account (account)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='用户';

-- 2. 客户（V2.1 将在此表 ADD pool_status / version / last_* 等 19 列）
CREATE TABLE IF NOT EXISTS customer (
  id          BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  name        VARCHAR(64)  NOT NULL COMMENT '客户姓名 / 称呼',
  phone_enc   VARBINARY(256) NOT NULL COMMENT 'AES-256-GCM 密文',
  phone_hash  CHAR(64)     NOT NULL COMMENT 'HMAC 盲索引，导入查重',
  phone_mask  VARCHAR(16)  NOT NULL COMMENT '138****2337，列表展示',
  wechat_id   VARCHAR(64)  DEFAULT NULL COMMENT '微信号（可选，搜索添加用）',
  remark      VARCHAR(128) NOT NULL COMMENT '微信备注名',
  company     VARCHAR(128) DEFAULT NULL COMMENT '公司名称',
  title       VARCHAR(64)  DEFAULT NULL COMMENT '职务 / 头衔',
  source      VARCHAR(32)  DEFAULT NULL COMMENT '客户来源',
  owner_id    BIGINT       DEFAULT NULL COMMENT '归属业务员；NULL=公共池',
  task_id     BIGINT       DEFAULT NULL COMMENT '关联任务',
  status      VARCHAR(16)  NOT NULL COMMENT 'PENDING/ASSIGNED/CONFIRMED/VERIFING/PASSED/REJECTED/TIMEOUT/INVALID',
  created_at  DATETIME(3)  DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  updated_at  DATETIME(3)  DEFAULT NULL COMMENT '更新时间 Asia/Shanghai',
  UNIQUE KEY uk_phone_hash (phone_hash),
  KEY idx_owner_status (owner_id, status),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='客户资料';

-- 3. 任务（V2.1 零 ALTER：分配 / 确认 / 回收判定不改）
CREATE TABLE IF NOT EXISTS task (
  id           BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  task_no      VARCHAR(32)  NOT NULL COMMENT '任务编号',
  owner_id     BIGINT       NOT NULL COMMENT '归属业务员 sys_user.id',
  customer_cnt INT          NOT NULL COMMENT '客户数',
  deadline     DATE         NOT NULL COMMENT '截止日期',
  status       VARCHAR(16)  NOT NULL COMMENT 'WAIT_CONFIRM/DOING/DONE/RECYCLED',
  confirmed_at DATETIME(3)  DEFAULT NULL COMMENT '确认时刻',
  created_at   DATETIME(3)  DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  UNIQUE KEY uk_task_no (task_no),
  KEY idx_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='联系任务';

-- 4. 验证记录（V2.1 零 ALTER：三态判定与 72h 超时扫描全部不改）
CREATE TABLE IF NOT EXISTS verification_record (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  customer_id   BIGINT       NOT NULL COMMENT '客户 id',
  sales_id      BIGINT       NOT NULL COMMENT '业务员 sys_user.id',
  status        VARCHAR(16)  NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING / PASSED / REJECTED / TIMEOUT',
  result_source VARCHAR(24)  DEFAULT NULL COMMENT 'MANUAL / AUTO_NOTIFY / TIMEOUT_SCHEDULER',
  apply_time    DATETIME(3)  NOT NULL COMMENT '发起时刻',
  timeout_at    DATETIME(3)  NOT NULL COMMENT 'apply_time + 72h',
  finish_time   DATETIME(3)  DEFAULT NULL COMMENT '完成时刻',
  evidence_url  VARCHAR(255) DEFAULT NULL COMMENT '通过凭证截图',
  retry_count   INT          NOT NULL DEFAULT 0 COMMENT '重试次数（≤2）',
  created_at    DATETIME(3)  DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  updated_at    DATETIME(3)  DEFAULT NULL COMMENT '更新时间 Asia/Shanghai',
  KEY idx_status_timeout (status, timeout_at),
  KEY idx_sales_status (sales_id, status),
  KEY idx_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='微信好友验证记录';

-- 5. 话术模板（V2.1.1 将 ALTER 本表：分层字段 + 废止 uk_type + 部分唯一索引）
CREATE TABLE IF NOT EXISTS tpl_template (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  type       VARCHAR(24) NOT NULL COMMENT 'VERIFY / INTRO / INTENT',
  content    TEXT        NOT NULL COMMENT '话术正文',
  updated_by BIGINT      DEFAULT NULL COMMENT '最近更新人 sys_user.id',
  updated_at DATETIME(3) DEFAULT NULL COMMENT '最近更新时刻',
  UNIQUE KEY uk_type (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='话术模板';

-- 6. 站内通知（V2.1 仅扩 type 枚举语义与长度至 VARCHAR(40)）
CREATE TABLE IF NOT EXISTS sys_notification (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  user_id    BIGINT      NOT NULL COMMENT '接收人 sys_user.id',
  type       VARCHAR(32) NOT NULL COMMENT '通知类型',
  content    VARCHAR(512) NOT NULL COMMENT '通知正文',
  is_read    TINYINT     DEFAULT 0 COMMENT '1=已阅 / 0=未阅',
  created_at DATETIME(3) DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  KEY idx_user_read (user_id, is_read)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='站内通知';

-- 7. 操作日志（V2.1 ADD biz_type / biz_id + idx_biz；V2.1.1 迁移脚本直接 INSERT 本表 7 列）
CREATE TABLE IF NOT EXISTS sys_operation_log (
  id         BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键',
  user_id    BIGINT      DEFAULT NULL COMMENT '操作人 sys_user.id',
  action     VARCHAR(64) DEFAULT NULL COMMENT '动作码',
  target     VARCHAR(64) DEFAULT NULL COMMENT '目标对象',
  detail     JSON        DEFAULT NULL COMMENT '明细（明文查看手机号必记）',
  ip         VARCHAR(45) DEFAULT NULL COMMENT '来源 IP',
  created_at DATETIME(3) DEFAULT NULL COMMENT '创建时间 Asia/Shanghai',
  KEY idx_user_time (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='操作日志（明文查看手机号必记）';

-- -----------------------------------------------------------------------------
-- Part 2. V1.0 基线种子
--   幂等口径：全部用「WHERE NOT EXISTS 守卫 + 先 UPDATE 后 INSERT」，
--   **不使用 ON DUPLICATE KEY UPDATE**。原因：
--     ① tpl_template 的 uk_type 会被 V2.1.1__alter_tpl_template.sql DROP，
--        唯一约束消失后 ON DUPLICATE KEY 无约束可依 → 重跑会插入重复行 →
--        破坏「快照恰 3 行」（V2.1.1__migrate_v1_templates.sql:56-59 会 SIGNAL '40926'）；
--     ② 统一守卫写法可让「基线重跑」与「模板种子」共用同一套幂等语义，
--        且绝不覆盖运维改过的 pwd_hash / status / role。
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- Part 2-1. bootstrap ADMIN（默认禁用）
--   id 固定为 1：V2.1.1__migrate_v1_templates.sql 的 CALL 以 p_operator=1 写入
--   sys_operation_log / tpl_change_log，V2.1.2__perf_user_scope.sql 以 created_by=1 写入
--   performance_rule —— 两者均无物理外键，但 id=1 必须真实存在以保证留痕可追溯。
--   ★ 默认 status=0（禁用）：pwd_hash 是"一次性随机值的 argon2id 哈希"，无人知晓原值，
--     禁用状态下不可登录；运维必须先重置密码再置 status=1。
--   ★ 守卫写法保证**不覆盖** pwd_hash / status / role（否则运维改过的密码会被冲掉）。
-- -----------------------------------------------------------------------------
INSERT INTO sys_user (id, name, account, pwd_hash, role, status, created_at, updated_at)
SELECT 1, '系统管理员', 'admin',
       '$argon2id$v=19$m=65536,t=3,p=4$tkLmya8eF+1GCNT7BIuylg==$tf9zMAZuFb74DWIa5QgSwv5Id1Ukw0ruOFt3WWgV34k=',
       'ADMIN', 0, NOW(3), NOW(3)
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM sys_user WHERE id = 1);

-- -----------------------------------------------------------------------------
-- Part 2-2. 三条 V1.0 话术模板（VERIFY / INTRO / INTENT）
--   ★ **硬依赖**：V2.1.1__migrate_v1_templates.sql:56-59 在快照行数 <> 3 时
--     SIGNAL '40926 V1.0 template snapshot count is not 3' —— 基线不提供这 3 行，
--     SOURCE#6 必然失败，并把 D-D 的"静默半迁移"再次放大。
--   ★ **必须用 WHERE NOT EXISTS 守卫，不得用 ON DUPLICATE KEY UPDATE**：
--     V2.1.1__alter_tpl_template.sql 会 DROP 掉本表的唯一键 uk_type；
--     唯一键消失后 ON DUPLICATE KEY 无约束可依，重跑会插入重复行 → 快照恰 3 行的断言失败。
--   ★ 正文为**确定性占位常量**（V1.0 文档未给出话术正文）：迁移脚本的 SHA2 校验是
--     "迁移前快照 vs 迁移后当前值"逐字比对，与正文内容无关，任何确定性正文均满足；
--     上线前由运营在后台替换（替换不影响 V2.1 迁移结论）。
-- -----------------------------------------------------------------------------
INSERT INTO tpl_template (type, content, updated_by, updated_at)
SELECT 'VERIFY', '您好，我是客脉CRM的商务顾问，想加您微信方便沟通合作事宜，方便通过一下吗？', 1, NOW(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM tpl_template WHERE type = 'VERIFY');

INSERT INTO tpl_template (type, content, updated_by, updated_at)
SELECT 'INTRO', '我们是客脉CRM服务商，专注企业客户线索管理与微信加粉转化。', 1, NOW(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM tpl_template WHERE type = 'INTRO');

INSERT INTO tpl_template (type, content, updated_by, updated_at)
SELECT 'INTENT', '您这边近期有企业微信获客与客户跟进的管理需求吗？我们可以提供免费试用与方案说明。', 1, NOW(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM tpl_template WHERE type = 'INTENT');

-- -----------------------------------------------------------------------------
-- Part 2-3. 基线自检 + 台账落账（基线自身的 DONE 行）
--   台账写法：先 UPDATE（重跑时 exec_no 累计，§16.3.2）再 INSERT（首次执行建行），
--   以 WHERE NOT EXISTS 守卫保持幂等，且不依赖 ON DUPLICATE KEY UPDATE。
-- -----------------------------------------------------------------------------
CALL km_assert((SELECT COUNT(*) FROM information_schema.tables
                 WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
                   AND table_name IN ('sys_user','customer','task','verification_record',
                                      'tpl_template','sys_notification','sys_operation_log')) = 7,
               'KM_MIGRATE_ABORT: V1.0 baseline tables missing (expect 7)');

CALL km_assert((SELECT COUNT(*) FROM tpl_template WHERE type IN ('VERIFY','INTRO','INTENT')) = 3,
               'KM_MIGRATE_ABORT: V1.0 template seed count is not 3');

UPDATE km_schema_migration
   SET exec_no     = exec_no + 1,
       started_at  = NOW(3),
       finished_at = NOW(3),
       status      = 'DONE',
       error_msg   = NULL
 WHERE script_name = '00_v1_baseline.sql';

INSERT INTO km_schema_migration (script_name, phase, status, exec_no, started_at, finished_at)
SELECT '00_v1_baseline.sql', 'BASELINE', 'DONE', 1, NOW(3), NOW(3) FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM km_schema_migration WHERE script_name = '00_v1_baseline.sql');

-- 基线结束。下一层：01_keimai_migrations.sql（字母序 01 > 00）。
