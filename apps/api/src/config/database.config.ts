/**
 * MySQL 8 主从读写分离配置与 DDL 迁移清单。
 *
 * 主库承载写与强一致读：抢领原子条件更新、callToken 台账、归属有效性校验、
 * 回流事务、结算写入。从库承载读：看板聚合、导出、轨迹时间线。
 * 原因是主从复制延迟会让「刚抢领 / 刚签发 token」的判定读到旧状态。
 *
 * 本文件同时是迁移执行顺序的唯一来源；docs/ddl/V2.1_increment.sql 是它的索引视图。
 */

import type { TypeOrmModuleOptions } from '@nestjs/typeorm';

export interface MySqlEndpoint {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly password: string;
  readonly database: string;
}

/** 一期轻量单机版 / 二期多实例双轨。默认 single，调用点零改动。 */
export type DeployMode = 'single' | 'cluster';

export function readDeployMode(env: NodeJS.ProcessEnv = process.env): DeployMode {
  return env.DEPLOY_MODE === 'cluster' ? 'cluster' : 'single';
}

export interface DatabaseConfig {
  readonly mode: DeployMode;
  readonly replication: {
    readonly master: MySqlEndpoint;
    readonly slaves: readonly MySqlEndpoint[];
    readonly selector: 'RR';
  };
  readonly timezone: string;
  readonly charset: string;
  readonly poolSize: number;
  readonly replicaLagAlertSec: number;
}

/** 必须走主库的读操作（避免复制延迟误判）。 */
export const MASTER_ONLY_READS: readonly string[] = [
  'POST /calls/token',
  'POST /calls/report (token ledger lookup)',
  'POST /customers/{id}/claim',
  'ownership_valid validation',
  'customer.version optimistic-lock read',
  'performance settlement write',
] as const;

/** 允许走从库的读操作。 */
export const REPLICA_READS: readonly string[] = [
  'GET /dashboard/daily',
  'dashboard snapshot aggregation',
  'export file generation',
  'GET /customers/{id}/trajectory',
  'readonly list queries',
] as const;

export interface MigrationFile {
  readonly order: number;
  readonly file: string;
  readonly description: string;
  /** false 表示仅为回滚演练产物，不参与正向执行。 */
  readonly forward: boolean;
  readonly dependsOn: readonly string[];
}

/**
 * T-02 全部迁移脚本及执行顺序。
 * 顺序与 docs/ddl/V2.1_increment.sql 的索引完全一致，无循环依赖。
 */
export const MIGRATION_FILES: readonly MigrationFile[] = [
  {
    order: 1,
    file: 'V2.1__create_increment_tables.sql',
    description:
      'V2.1 new tables and the read-only baseline trigger; V1.0 sys_operation_log is not recreated',
    forward: true,
    dependsOn: [],
  },
  {
    order: 2,
    file: 'V2.1__alter_v1_tables.sql',
    description:
      'sys_user / customer / sys_operation_log / sys_notification increments; zero ALTER on verification_record and task',
    forward: true,
    dependsOn: ['V2.1__create_increment_tables.sql'],
  },
  {
    order: 3,
    file: 'V2.1__seed_enums_and_config.sql',
    description: 'All CFG_* seeds, excluding the three retired return keys and the L1 constant',
    forward: true,
    dependsOn: ['V2.1__create_increment_tables.sql'],
  },
  {
    order: 4,
    file: 'V2.1.1__alter_tpl_template.sql',
    description:
      'tpl_template layering columns, retire the legacy unique key, partial unique index for one system default per type',
    forward: true,
    dependsOn: ['V2.1__alter_v1_tables.sql'],
  },
  {
    order: 5,
    file: 'V2.1.1__create_template_tables.sql',
    description:
      'Five template tables; tpl_favorite has exactly three columns; no browsing behavior table',
    forward: true,
    dependsOn: ['V2.1.1__alter_tpl_template.sql'],
  },
  {
    order: 6,
    file: 'V2.1.1__migrate_v1_templates.sql',
    description:
      'Lossless migration of three legacy templates to PUBLIC+GLOBAL+is_system_default=1+ENABLED with snapshot and idempotency',
    forward: true,
    dependsOn: ['V2.1.1__alter_tpl_template.sql', 'V2.1.1__create_template_tables.sql'],
  },
  {
    order: 7,
    file: 'V2.1.1__rollback_v1_templates.sql',
    description:
      'Migration rollback script; manual use in rollback drills only, skipped in forward execution',
    forward: false,
    dependsOn: ['V2.1.1__migrate_v1_templates.sql'],
  },
  {
    order: 8,
    file: 'V2.1.1__seed_templates.sql',
    description:
      'Template CFG_* seeds; preserve existing values so the migration flag is not reset',
    forward: true,
    dependsOn: ['V2.1__seed_enums_and_config.sql', 'V2.1.1__create_template_tables.sql'],
  },
  {
    order: 9,
    file: 'V2.1.2__perf_user_scope.sql',
    description:
      'R-A: enable performance_rule USER rows, three snapshot columns, seed and the two worked examples',
    forward: true,
    dependsOn: ['V2.1__create_increment_tables.sql', 'V2.1__seed_enums_and_config.sql'],
  },
  {
    order: 10,
    file: 'V2.1.2__alter_tpl_transfer.sql',
    description:
      'R-D: ownership transfer audit columns, secondary confirmation columns, three new tpl_change_log actions',
    forward: true,
    dependsOn: ['V2.1.1__alter_tpl_template.sql', 'V2.1.1__create_template_tables.sql'],
  },
  {
    order: 11,
    file: 'V2.1.2__seed_defaults.sql',
    description:
      'R-B retire three return keys; R-E soft reminder switch; R-A target key convergence',
    forward: true,
    dependsOn: ['V2.1__seed_enums_and_config.sql'],
  },
  {
    order: 12,
    file: 'V2.1.3__customer_company_profile.sql',
    description:
      'Customer company-profile columns for the QCC export template: establish_date / registered_address / registered_zip / more_phones',
    forward: true,
    dependsOn: ['V2.1__alter_v1_tables.sql'],
  },
] as const;

/** 正向执行顺序（排除回滚脚本），供迁移执行器直接使用。 */
// prettier-ignore
export const MIGRATION_EXECUTION_ORDER: readonly string[] = MIGRATION_FILES
  .filter((item) => item.forward)
  .sort((a, b) => a.order - b.order)
  .map((item) => item.file);

/** 仅回滚演练使用的脚本。 */
// prettier-ignore
export const ROLLBACK_ONLY_FILES: readonly string[] = MIGRATION_FILES
  .filter((item) => !item.forward)
  .map((item) => item.file);

export const MIGRATION_INDEX_FILE = 'docs/ddl/V2.1_increment.sql' as const;
export const MIGRATION_DIRECTORY = 'apps/api/src/migrations' as const;

/**
 * V1.0 基线迁移脚本（§16.1.3 / §16.6.1 修订三）。
 *
 * ★ **基线不在正向链内** —— 它既不在 MIGRATION_FILES，也不在 MIGRATION_EXECUTION_ORDER。
 *   基线是被迁移的**起点**而非链中的一环：链内顺序由 `order` 决定，基线顺序由
 *   initdb.d **顶层文件名字母序**决定（`00_v1_baseline.sql` < `01_keimai_migrations.sql`）。
 *   把它塞进 MIGRATION_FILES 会破坏 QA 静态契约 tests/verify_m1.py 的 C2.5 / C2.6，
 *   故此处只以独立常量声明其存在与位置。
 */
export const BASELINE_MIGRATION_FILE = '00_v1_baseline.sql' as const;

/** 迁移脚本分布的两个目录（§16.6.1）：V1.0 基线与 forward 脚本分处两地。 */
export const MIGRATION_DIRECTORIES = ['deploy/mysql/init', 'apps/api/src/migrations'] as const;

function readInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 构造主从数据源配置；全部连接使用 Asia/Shanghai 与 +08:00。 */
export function loadDatabaseConfig(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const username = env.DB_USER ?? 'keimai';
  const password = env.DB_PASSWORD ?? '';
  const database = env.DB_NAME ?? 'keimai';

  const master: MySqlEndpoint = {
    host: env.DB_MASTER_HOST ?? 'mysql-master',
    port: readInt(env.DB_MASTER_PORT, 3306),
    username,
    password,
    database,
  };

  const mode = readDeployMode(env);
  // single 下空集合恒为 []（绝不用 undefined）；cluster 分支逐字保留二期形态。
  const slaves: MySqlEndpoint[] =
    mode === 'single'
      ? []
      : [
          {
            host: env.DB_REPLICA_1_HOST ?? 'mysql-replica-1',
            port: readInt(env.DB_REPLICA_1_PORT, 3306),
            username,
            password,
            database,
          },
          {
            host: env.DB_REPLICA_2_HOST ?? 'mysql-replica-2',
            port: readInt(env.DB_REPLICA_2_PORT, 3306),
            username,
            password,
            database,
          },
        ];

  return {
    mode,
    replication: { master, slaves, selector: 'RR' },
    timezone: env.DB_TIME_ZONE ?? '+08:00',
    charset: 'utf8mb4_0900_ai_ci',
    poolSize: readInt(env.DB_POOL_LIMIT, 8),
    replicaLagAlertSec: readInt(env.DB_REPLICA_LAG_ALERT_SEC, 3),
  };
}

/** 生成 NestJS TypeORM 配置；实体由后续任务注册，本轮骨架不自动同步结构。 */
export function createTypeOrmOptions(env: NodeJS.ProcessEnv = process.env): TypeOrmModuleOptions {
  const config = loadDatabaseConfig(env);
  if (config.mode === 'single') {
    // 第一期：单实例直连，**不产生 replication key**（QA 会断言其不存在）。
    return {
      type: 'mysql',
      host: config.replication.master.host,
      port: config.replication.master.port,
      username: config.replication.master.username,
      password: config.replication.master.password,
      database: config.replication.master.database,
      timezone: config.timezone,
      charset: config.charset,
      extra: {
        connectionLimit: config.poolSize,
        dateStrings: false,
        supportBigNumbers: true,
        bigNumberStrings: false,
        // MySQL 8 默认认证插件为 caching_sha2_password：客户端需取服务端 RSA 公钥
        // 才能加密口令，否则报 "Server requested authentication using
        // caching_sha2_password, which needs the server's RSA public key"。
        // 连接发生在容器内网（DB 不出公网），允许取公钥是安全的。
        allowPublicKeyRetrieval: true,
      },
      entities: [],
      // ★ 必须为 true：实体元数据由各业务模块的 TypeOrmModule.forFeature 注册，
      //   autoLoadEntities=false 时 DataSource 收集不到任何实体，运行期报
      //   "No metadata for \"XxxEntity\" was found"（服务端真实启动时暴露）。
      autoLoadEntities: true,
      synchronize: false,
      migrationsRun: false,
      migrationsTableName: 'km_migration_history',
      logging: false,
    };
  }
  // 第二期：原主从形态逐字保留。
  return {
    type: 'mysql',
    replication: {
      master: { ...config.replication.master },
      slaves: config.replication.slaves.map((slave) => ({ ...slave })),
      selector: 'RR',
    },
    database: config.replication.master.database,
    timezone: config.timezone,
    charset: config.charset,
    extra: {
      connectionLimit: config.poolSize,
      dateStrings: false,
      supportBigNumbers: true,
      bigNumberStrings: false,
      // 同 single 分支：MySQL 8 caching_sha2_password 需要服务端 RSA 公钥。
      allowPublicKeyRetrieval: true,
    },
    entities: [],
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    migrationsTableName: 'km_migration_history',
    logging: false,
  };
}
