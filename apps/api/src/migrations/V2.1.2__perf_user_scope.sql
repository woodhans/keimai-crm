-- =============================================================================
-- V2.1.2__perf_user_scope.sql
-- R-A / R-C：启用 performance_rule 的 USER 作用域并固化结算快照。执行顺序 9 / 11。
--
-- 【R-A 口径】
--   生效月目标 M_eff 优先级：USER 显式月目标 > USER 日目标 x 22 > GLOBAL 月目标。
--   系数 22 固定，不随实际工作日、节假日、请假浮动。
--   结算基准恒为当月生效月目标；日目标不直接参与结算公式（不作除数/乘数/加数），
--   仅在配置期通过 x22 推导 M_eff，并在过程期用于业绩卡、看板与 18:00 提醒。
--   GLOBAL 月目标与 GLOBAL 日目标是两个独立可改字段，互不自动联动。
--   月中修改默认次月 1 日生效；确需当月生效须 ADMIN 显式勾选 immediate_recalc
--   并填写原因，仅重算当月 DRAFT 且写 performance_recalc_log 前后快照。
--   CONFIRMED / PAID 永不重算，修正须走申诉生成新版本 DRAFT。
--
-- 【R-C 双算例（money.util.ts / settlement.spec.ts 必须同时覆盖）】
--   算例 1：GLOBAL 660/月，500 通 -> MIN(500/660,1)=0.7575757575... -> 7575.76 元
--   算例 2：USER 日目标 20 -> M_eff=20x22=440，400 通
--           -> MIN(400/440,1)=0.9090909090... -> 9090.91 元
--   全程 DECIMAL(20,10) + decimal.js 未截断原值，最后一步才 ROUND_HALF_UP(2)，
--   禁止展示值或低精度截断值参与乘法。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 【1】启用 USER 行：注释语义 + 索引（列本身在 V2.1 已是可写 INT，无需改类型）
-- -----------------------------------------------------------------------------
ALTER TABLE performance_rule
  MODIFY COLUMN scope_type VARCHAR(16) NOT NULL DEFAULT 'GLOBAL'
    COMMENT 'GLOBAL / USER（R-A 已启用）/ DEPT（本迭代不启用）；优先级 USER > GLOBAL',
  MODIFY COLUMN daily_target INT NULL DEFAULT 30
    COMMENT '日目标，可写；NULL 表示 USER 未设置；仅展示/提醒/推导月目标，不参与结算',
  MODIFY COLUMN monthly_target INT NULL DEFAULT 660
    COMMENT '月目标，可写；NULL 表示 USER 未设显式月目标（此时由日目标 x22 推导）；结算唯一分母';

ALTER TABLE performance_rule
  ADD KEY idx_user_scope (scope_type, scope_id, month),
  ALGORITHM=INPLACE, LOCK=NONE;

-- -----------------------------------------------------------------------------
-- 【2】performance_result 增三列：结算月快照，全部 ADD COLUMN ... DEFAULT
-- -----------------------------------------------------------------------------
ALTER TABLE performance_result
  ADD COLUMN rule_scope_snapshot VARCHAR(16) NOT NULL DEFAULT 'GLOBAL'
    COMMENT '结算所用规则作用域快照：GLOBAL / USER',
  ADD COLUMN monthly_target_used INT NOT NULL DEFAULT 660
    COMMENT '结算所用当月生效月目标 M_eff 快照（唯一分母）',
  ADD COLUMN daily_target_snapshot INT NOT NULL DEFAULT 30
    COMMENT '结算时日目标快照，仅供审计与展示，不参与结算';

-- -----------------------------------------------------------------------------
-- 【3】种子：GLOBAL 行（USER 级别由 ADMIN 在运行期配置）
--     valid_seconds 取自 sys_config 的 L2 默认值，且只通过月初冻结任务更新；
--     本 INSERT 不触碰任何既有行的只读基线，不触发只读触发器。
-- -----------------------------------------------------------------------------
SET @bootstrap_month := DATE_FORMAT(NOW(3), '%Y-%m');
SET @bootstrap_effective := DATE_FORMAT(NOW(3), '%Y-%m-01');
SET @l2_default := (SELECT config_value FROM sys_config
                     WHERE config_key = 'CFG_L2_DEFAULT_SEC'
                       AND scope = 'GLOBAL' AND scope_id = 0);
SET @l2_default_int := IF(@l2_default IS NULL, 30, CAST(@l2_default AS UNSIGNED));
SET @global_monthly := (SELECT config_value FROM sys_config
                         WHERE config_key = 'CFG_PERF_GLOBAL_MONTHLY_TARGET'
                           AND scope = 'GLOBAL' AND scope_id = 0);
SET @global_daily := (SELECT config_value FROM sys_config
                       WHERE config_key = 'CFG_PERF_GLOBAL_DAILY_TARGET'
                         AND scope = 'GLOBAL' AND scope_id = 0);

INSERT INTO performance_rule
  (month, scope_type, scope_id, salary_amount, daily_target, monthly_target,
   valid_seconds, valid_seconds_source, valid_seconds_frozen_at, settle_mode,
   effective_from, immediate_recalc, change_reason, version, created_by)
VALUES
  (@bootstrap_month, 'GLOBAL', 0, 10000.00,
   IF(@global_daily IS NULL, 30, CAST(@global_daily AS UNSIGNED)),
   IF(@global_monthly IS NULL, 660, CAST(@global_monthly AS UNSIGNED)),
   @l2_default_int, 'L2_SNAPSHOT', NOW(3), 'LINEAR',
   @bootstrap_effective, 0, 'R-A GLOBAL 基线种子', 1, 1)
ON DUPLICATE KEY UPDATE
  daily_target   = VALUES(daily_target),
  monthly_target = VALUES(monthly_target),
  change_reason  = VALUES(change_reason),
  updated_at     = CURRENT_TIMESTAMP(3);

-- USER 行示例（仅注释，不写入生产数据）：
--   INSERT INTO performance_rule
--     (month, scope_type, scope_id, salary_amount, daily_target, monthly_target,
--      valid_seconds, valid_seconds_source, settle_mode, effective_from, version, created_by)
--   VALUES
--     (@bootstrap_month, 'USER', :sales_id, 10000.00, 20, NULL,
--      @l2_default_int, 'L2_SNAPSHOT', 'LINEAR', @bootstrap_effective, 1, :admin_id);
--   -> monthly_target NULL 表示未设显式月目标，M_eff = 20 x 22 = 440；
--      400 通 -> 9090.91 元。
--   若同时设了 monthly_target=500，则 M_eff=500（显式月目标优先），日目标仅展示。

-- -----------------------------------------------------------------------------
-- 【4】静态验收要点（供 QA 与 settlement.spec.ts 对齐）
--   1) 优先级 USER 显式月目标 > USER 日目标 x22 > GLOBAL 月目标；
--   2) 月中改默认次月生效，CONFIRMED/PAID 零重算（40915）；
--   3) performance_result 三列快照可审计，uk_month_sales_version / uk_current 生效；
--   4) completion_rate 为 DECIMAL(20,10)，禁止低精度列与展示值参与乘法。
-- -----------------------------------------------------------------------------

-- 脚本结束。
