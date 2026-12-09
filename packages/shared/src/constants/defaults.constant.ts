/**
 * sys_config 的 CFG_* 键与默认值的唯一来源。
 * SQL 种子脚本、后端读取、Web 展示、端侧最小版本门禁都必须引用此处取值。
 *
 * R-B 已废止三个回流键，列于 DEPRECATED_CONFIG_KEYS，仅用于迁移清理与静态审查；
 * 任何运行期代码都不得再读取或写入它们。
 * L1 出厂阈值是代码常量（threshold.enum.ts），不入库、不出现在 CONFIG_KEYS。
 */

export const CONFIG_KEYS = {
  L2_DEFAULT_SEC: 'CFG_L2_DEFAULT_SEC',
  COOLDOWN_HOURS: 'CFG_COOLDOWN_HOURS',
  CLAIM_LIMIT: 'CFG_CLAIM_LIMIT',
  TAG_MAX_PER_FOLLOWUP: 'CFG_TAG_MAX_PER_FOLLOWUP',
  TOKEN_TTL_SEC: 'CFG_TOKEN_TTL_SEC',
  TOKEN_SNAPSHOT_RETENTION_DAYS: 'CFG_TOKEN_SNAPSHOT_RETENTION_DAYS',
  EXPORT_DAILY_PER_ACCOUNT: 'CFG_EXPORT_DAILY_PER_ACCOUNT',
  EXPORT_DAILY_FULL: 'CFG_EXPORT_DAILY_FULL',
  EXPORT_MAX_MONTHS: 'CFG_EXPORT_MAX_MONTHS',
  EXPORT_LINK_TTL_HOURS: 'CFG_EXPORT_LINK_TTL_HOURS',
  UNCLAIMED_TTL_HOURS: 'CFG_UNCLAIMED_TTL_HOURS',
  MIN_APP_VERSION: 'CFG_MIN_APP_VERSION',
  SUPERVISOR_CAN_SET_L3: 'CFG_SUPERVISOR_CAN_SET_L3',
  PLAIN_EXPORT_ENABLED: 'CFG_PLAIN_EXPORT_ENABLED',
  PERF_USER_SCOPE_ENABLED: 'CFG_PERF_USER_SCOPE_ENABLED',
  PERF_GLOBAL_MONTHLY_TARGET: 'CFG_PERF_GLOBAL_MONTHLY_TARGET',
  PERF_GLOBAL_DAILY_TARGET: 'CFG_PERF_GLOBAL_DAILY_TARGET',
  FOLLOWUP_HARD_GATE_ENABLED: 'CFG_FOLLOWUP_HARD_GATE_ENABLED',
  TPL_V1_MIGRATED: 'CFG_TPL_V1_MIGRATED',
  TPL_ATTACH_MAX_COUNT: 'CFG_TPL_ATTACH_MAX_COUNT',
  TPL_ATTACH_TOTAL_MB: 'CFG_TPL_ATTACH_TOTAL_MB',
  TPL_FILE_MB: 'CFG_TPL_FILE_MB',
  TPL_AV_MB: 'CFG_TPL_AV_MB',
  TPL_PRIVATE_RETENTION_DAYS: 'CFG_TPL_PRIVATE_RETENTION_DAYS',
  TPL_SIGNED_URL_TTL_SEC: 'CFG_TPL_SIGNED_URL_TTL_SEC',
  TPL_PRIVATE_MAX_PER_USER: 'CFG_TPL_PRIVATE_MAX_PER_USER',
  TPL_PRIVATE_TOTAL_MB: 'CFG_TPL_PRIVATE_TOTAL_MB',
  TPL_DEPT_PARTITION_ENABLED: 'CFG_TPL_DEPT_PARTITION_ENABLED',
  TPL_SHARE_ENABLED: 'CFG_TPL_SHARE_ENABLED',
  TPL_AUDIT_EXCEPTION_ENABLED: 'CFG_TPL_AUDIT_EXCEPTION_ENABLED',
  EXPORT_INCLUDE_TEMPLATE_TEXT: 'CFG_EXPORT_INCLUDE_TEMPLATE_TEXT',
} as const;

export type ConfigKey = (typeof CONFIG_KEYS)[keyof typeof CONFIG_KEYS];

export const CONFIG_VALUE_TYPE = {
  INT: 'INT',
  DECIMAL: 'DECIMAL',
  BOOL: 'BOOL',
  STRING: 'STRING',
  JSON: 'JSON',
} as const;
export type ConfigValueType = (typeof CONFIG_VALUE_TYPE)[keyof typeof CONFIG_VALUE_TYPE];

export interface ConfigDefault {
  readonly key: ConfigKey;
  readonly value: string;
  readonly valueType: ConfigValueType;
  readonly description: string;
}

/** 全部默认配置，按 CONFIG_KEYS 声明顺序排列，供种子脚本逐项对齐。 */
export const DEFAULT_CONFIG: readonly ConfigDefault[] = [
  {
    key: CONFIG_KEYS.L2_DEFAULT_SEC,
    value: '30',
    valueType: 'INT',
    description: 'L2 global default threshold in seconds',
  },
  {
    key: CONFIG_KEYS.COOLDOWN_HOURS,
    value: '24',
    valueType: 'INT',
    description: 'Pool return cooldown hours, the only anti-abuse mechanism',
  },
  {
    key: CONFIG_KEYS.CLAIM_LIMIT,
    value: '200',
    valueType: 'INT',
    description: 'Max customers held in pool per sales',
  },
  {
    key: CONFIG_KEYS.TAG_MAX_PER_FOLLOWUP,
    value: '5',
    valueType: 'INT',
    description: 'Max business tags per follow-up',
  },
  {
    key: CONFIG_KEYS.TOKEN_TTL_SEC,
    value: '300',
    valueType: 'INT',
    description: 'callToken active TTL in seconds',
  },
  {
    key: CONFIG_KEYS.TOKEN_SNAPSHOT_RETENTION_DAYS,
    value: '30',
    valueType: 'INT',
    description: 'callToken snapshot retention in days',
  },
  {
    key: CONFIG_KEYS.EXPORT_DAILY_PER_ACCOUNT,
    value: '5',
    valueType: 'INT',
    description: 'Daily export requests per account',
  },
  {
    key: CONFIG_KEYS.EXPORT_DAILY_FULL,
    value: '2',
    valueType: 'INT',
    description: 'Daily full exports per account',
  },
  {
    key: CONFIG_KEYS.EXPORT_MAX_MONTHS,
    value: '12',
    valueType: 'INT',
    description: 'Max month span per export',
  },
  {
    key: CONFIG_KEYS.EXPORT_LINK_TTL_HOURS,
    value: '24',
    valueType: 'INT',
    description: 'Export link TTL in hours',
  },
  {
    key: CONFIG_KEYS.UNCLAIMED_TTL_HOURS,
    value: '24',
    valueType: 'INT',
    description: 'Unclaimed call TTL in hours',
  },
  {
    key: CONFIG_KEYS.MIN_APP_VERSION,
    value: '2.1.0',
    valueType: 'STRING',
    description: 'Minimum APK version gate',
  },
  {
    key: CONFIG_KEYS.SUPERVISOR_CAN_SET_L3,
    value: 'TRUE',
    valueType: 'BOOL',
    description: 'Allow supervisor to set customer-level threshold',
  },
  {
    key: CONFIG_KEYS.PLAIN_EXPORT_ENABLED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Plain phone export special approval disabled by default',
  },
  {
    key: CONFIG_KEYS.PERF_USER_SCOPE_ENABLED,
    value: 'TRUE',
    valueType: 'BOOL',
    description: 'Enable performance USER scope (R-A)',
  },
  {
    key: CONFIG_KEYS.PERF_GLOBAL_MONTHLY_TARGET,
    value: '660',
    valueType: 'INT',
    description: 'GLOBAL monthly call target',
  },
  {
    key: CONFIG_KEYS.PERF_GLOBAL_DAILY_TARGET,
    value: '30',
    valueType: 'INT',
    description: 'GLOBAL daily call target, not used in settlement',
  },
  {
    key: CONFIG_KEYS.FOLLOWUP_HARD_GATE_ENABLED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Soft follow-up reminder, no hard dial block (R-E)',
  },
  {
    key: CONFIG_KEYS.TPL_V1_MIGRATED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Legacy three-template migration idempotency flag',
  },
  {
    key: CONFIG_KEYS.TPL_ATTACH_MAX_COUNT,
    value: '5',
    valueType: 'INT',
    description: 'Max attachments per template',
  },
  {
    key: CONFIG_KEYS.TPL_ATTACH_TOTAL_MB,
    value: '100',
    valueType: 'INT',
    description: 'Total attachment MB per template',
  },
  {
    key: CONFIG_KEYS.TPL_FILE_MB,
    value: '20',
    valueType: 'INT',
    description: 'Single regular file MB limit',
  },
  {
    key: CONFIG_KEYS.TPL_AV_MB,
    value: '100',
    valueType: 'INT',
    description: 'Single audio/video file MB limit',
  },
  {
    key: CONFIG_KEYS.TPL_PRIVATE_RETENTION_DAYS,
    value: '30',
    valueType: 'INT',
    description: 'Private template logical-delete retention days',
  },
  {
    key: CONFIG_KEYS.TPL_SIGNED_URL_TTL_SEC,
    value: '300',
    valueType: 'INT',
    description: 'Attachment signed URL TTL in seconds',
  },
  {
    key: CONFIG_KEYS.TPL_PRIVATE_MAX_PER_USER,
    value: '50',
    valueType: 'INT',
    description: 'Max private templates per user',
  },
  {
    key: CONFIG_KEYS.TPL_PRIVATE_TOTAL_MB,
    value: '200',
    valueType: 'INT',
    description: 'Total private attachment MB per user',
  },
  {
    key: CONFIG_KEYS.TPL_DEPT_PARTITION_ENABLED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'DEPT partition switch, always off in this iteration',
  },
  {
    key: CONFIG_KEYS.TPL_SHARE_ENABLED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Owner share exception switch',
  },
  {
    key: CONFIG_KEYS.TPL_AUDIT_EXCEPTION_ENABLED,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Admin audit exception switch',
  },
  {
    key: CONFIG_KEYS.EXPORT_INCLUDE_TEMPLATE_TEXT,
    value: 'FALSE',
    valueType: 'BOOL',
    description: 'Attach read-only template text column to export',
  },
] as const;

/** R-B 废止的回流键：禁止运行期读取 / 写入，仅保留给迁移清理与静态审查。 */
export const DEPRECATED_CONFIG_KEYS: readonly string[] = [
  'CFG_RETURN_N',
  'CFG_TOUCH_DEBOUNCE_MIN',
  'CFG_RETURN_LIMIT_MONTH',
] as const;

/** 绩效默认常量（与 sys_config 的 GLOBAL 键一致）。 */
export const PERFORMANCE_DEFAULTS = {
  GLOBAL_MONTHLY_TARGET: 660,
  GLOBAL_DAILY_TARGET: 30,
  SALARY_AMOUNT: '10000.00',
  WORKDAYS_PER_MONTH: 22,
  MIN_APP_VERSION: '2.1.0',
} as const;

/** 三端共用的应用契约常量（版本 / 时区 / 前缀 / 最低版本）。 */
export const APP_CONTRACT = {
  VERSION: '2.1.0',
  TIMEZONE: 'Asia/Shanghai',
  API_OFFSET: '+08:00',
  GLOBAL_PREFIX: '/api/v1',
  MIN_APP_VERSION: '2.1.0',
} as const;

/** 时区与传输口径。 */
export const TIME_CONTRACT = {
  TIMEZONE: 'Asia/Shanghai',
  DB_WALL_CLOCK_TYPE: 'DATETIME(3)',
  API_OFFSET: '+08:00',
} as const;

/** Redis 事件通道由 events/event-catalog.ts 单一来源定义，此处不重复声明。 */
export const CLAIM_LOCK_PREFIX = 'km:lock:claim:' as const;
export const DASHBOARD_KEY_PREFIX = 'km:dash:' as const;

/** 按 key 查默认配置；不存在时返回 undefined，调用方必须显式处理。 */
export function findConfigDefault(key: ConfigKey): ConfigDefault | undefined {
  return DEFAULT_CONFIG.find((item) => item.key === key);
}
