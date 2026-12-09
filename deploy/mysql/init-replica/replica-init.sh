#!/usr/bin/env bash
# =============================================================================
# replica-init.sh —— 一次性主从复制链路编排（KeiMai CRM 自建部署）
#
# 规格来源：docs/技术文档_增量V2.1.md §16.2.2 / §16.2.3 / §16.2.4
#           （KM-TDD-2026-002 V2.1.3 裁决二：E-3 从库 schema 归属与复制链路责任边界）
#
# ★ 为什么需要本脚本（§16.2.2）：
#   E-3 的根因正是「复制链路靠人记得执行」→ 链路永远空集 → 复制项永远无法取证。
#   本脚本随仓库自持，compose 服务 `mysql-replica-init` 一次性执行，幂等可重复；
#   生产环境可由运维接管同一脚本，但不再依赖「人工记得执行」。
#
# ★ 本脚本的五个动作（§16.2.2）：
#   动作 1（主库）  幂等创建复制账号 REPL_USER + 授予 REPLICATION SLAVE / REPLICATION CLIENT。
#   动作 2（从库）  ★ 半同步**自适应探测与启用**：探测插件/变量 → INSTALL PLUGIN（未加载时）
#                   → SET GLOBAL <plugin>_enabled=1；未命中则显式 WARNING 并以异步模式继续。
#                   ★ 必须在动作 3 之前完成（I/O 线程首次连接即以半同步身份注册）。
#   动作 3（从库）  CHANGE MASTER TO（GTID 自动定位）+ START REPLICA。
#   动作 4（轮询）  等待两台从库 Replica_IO_Running=Yes + Replica_SQL_Running=Yes
#                   + Seconds_Behind_Source ≤ 1，最长 WAIT_TIMEOUT_SEC（默认 300s）。
#   动作 5（取证）  打印两台从库的 Rpl_semi_sync% 状态 + 主库 Rpl_semi_sync_master_clients。
#
# ★ 红线：
#   R-1 主库数据卷重建（down -v）时，两个从库数据卷必须同步重建。
#   R-2 从库禁止挂载 /docker-entrypoint-initdb.d —— 从库 schema 100% 来自主库 binlog 复制。
#   R-3 本脚本禁止在任何从库上执行 DDL / DML；唯一职责是「建账号 + 建链路 + 等待追平」。
#   R-4 从库 healthcheck 保持 mysqladmin ping，不得把「复制线程 Running」写进健康判据
#      （否则与本脚本依赖的 service_healthy 形成死锁）。
#
# ★ 口令红线：所有口令一律经 MYSQL_PWD 环境变量传递，**不得**进入 argv / 日志。
#   含口令的 SQL（CHANGE MASTER TO）经 stdin heredoc 送入客户端，不出现在进程参数里。
#
# ★ 退出码：0 = 成功（链路建立且已追平）；1 = 失败（超时或异常）。
# =============================================================================

set -euo pipefail

# --------------------------------------------------------------------------- #
# 配置（全部可用环境变量覆盖；compose 服务负责注入）
# --------------------------------------------------------------------------- #
MASTER_HOST="${MASTER_HOST:-mysql-master}"
MASTER_PORT="${MASTER_PORT:-3306}"
DB_NAME="${DB_NAME:-keimai}"
REPL_USER="${REPL_USER:-keimai_repl}"
REPL_PASSWORD="${REPL_PASSWORD:-CHANGE_ME}"
REPLICA_HOSTS="${REPLICA_HOSTS:-mysql-replica-1 mysql-replica-2}"
WAIT_TIMEOUT_SEC="${WAIT_TIMEOUT_SEC:-300}"
MAX_LAG_SEC="${MAX_LAG_SEC:-1}"
MYSQL_ROOT_PASSWORD="${MYSQL_ROOT_PASSWORD:-CHANGE_ME}"

# 36 张业务表 + 台账表（§16.4.1）—— 复制追平判据
EXPECTED_TABLE_COUNT=37
EXPECTED_LEDGER_DONE=12

# --------------------------------------------------------------------------- #
# 输出helpers
# --------------------------------------------------------------------------- #
log()  { printf '[replica-init] %s\n' "$*"; }
warn() { printf '[replica-init][WARN] %s\n' "$*" >&2; }
die()  { printf '[replica-init][ERROR] %s\n' "$*" >&2; exit 1; }

# sql_escape <string>：把单引号转义为两个单引号，供拼进 SQL 字面量。
sql_escape() {
  printf '%s' "${1//\'/\'\'}"
}

# mysql_root <host> [extra args...]：以 root 身份对指定主机执行 **从 stdin 读取** 的 SQL。
# 口令只经 MYSQL_PWD 传入（不进 argv）。
mysql_root() {
  local host="$1"; shift
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${host}" -P "${MASTER_PORT}" \
    -uroot "$@"
}

# --------------------------------------------------------------------------- #
# 动作 0：等待主库可达（依赖 service_healthy，此处为兜底重试）
# --------------------------------------------------------------------------- #
wait_master_ready() {
  local waited=0
  while [ "${waited}" -lt "${WAIT_TIMEOUT_SEC}" ]; do
    if MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysqladmin --protocol=tcp -h "${MASTER_HOST}" \
        -P "${MASTER_PORT}" -uroot ping --silent >/dev/null 2>&1; then
      log "主库 ${MASTER_HOST}:${MASTER_PORT} 可达"
      return 0
    fi
    sleep 3
    waited=$((waited + 3))
  done
  return 1
}

# --------------------------------------------------------------------------- #
# 动作 1：在主库上幂等创建复制账号
# --------------------------------------------------------------------------- #
create_repl_account() {
  local user esc_user esc_pwd
  user="$(sql_escape "${REPL_USER}")"
  esc_pwd="$(sql_escape "${REPL_PASSWORD}")"
  log "动作 1：在主库 ${MASTER_HOST} 幂等创建复制账号 ${REPL_USER}@%"
  # CREATE USER IF NOT EXISTS + GRANT 均为幂等；口令经 stdin 传入，不进 argv。
  mysql_root "${MASTER_HOST}" <<SQL
CREATE USER IF NOT EXISTS '${user}'@'%' IDENTIFIED BY '${esc_pwd}';
GRANT REPLICATION SLAVE, REPLICATION CLIENT ON *.* TO '${user}'@'%';
SQL
  log "动作 1 完成：复制账号已就绪"
}

# --------------------------------------------------------------------------- #
# 动作 2：从库半同步启用（★ 自适应探测与安装，§16.2.2 动作 2 / §16.2.4）
#   ① 探测：SELECT @@plugin_dir + information_schema.plugins + SHOW VARIABLES LIKE 'rpl_semi_sync%'
#   ② 命中候选（semisync_slave.so 优先、semisync_replica.so 兜底）
#        → INSTALL PLUGIN（未加载时）→ SET GLOBAL <plugin>_enabled=1
#   ③ 未命中 → 打印显式 WARNING 并**继续**（复制以异步模式工作，不得让从库起不来）
#   ④ ★ 顺序铁律：插件安装与 SET GLOBAL 必须在 CHANGE MASTER TO + START REPLICA **之前**完成
#        —— 这样 I/O 线程首次连接即以半同步身份注册，无需再 STOP/START REPLICA IO_THREAD。
#   ⚠️ 从库的 compose command **不得**写 --plugin-load-add（插件名有误会让 mysqld Abort）。
# --------------------------------------------------------------------------- #

# 探测从库上已安装的半同步插件；输出插件名（rpl_semi_sync_slave / rpl_semi_sync_replica），无则空
probe_installed_semisync_plugin() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "$1" -P "${MASTER_PORT}" \
    -uroot --batch --skip-column-names -e \
    "SELECT PLUGIN_NAME FROM information_schema.plugins
      WHERE PLUGIN_NAME IN ('rpl_semi_sync_slave','rpl_semi_sync_replica');" 2>/dev/null \
    | head -n 1
}

# 探测从库上已暴露的半同步变量名（插件已加载 → 变量必然存在）
probe_semisync_variable() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "$1" -P "${MASTER_PORT}" \
    -uroot --batch --skip-column-names -e \
    "SHOW VARIABLES LIKE 'rpl_semi_sync%';" 2>/dev/null \
    | awk -F'\t' '{print $1}' | grep -E '^(rpl_semi_sync_slave|rpl_semi_sync_replica)_enabled$' \
    | head -n 1
}

# 尝试安装半同步插件：$1=host $2=插件名 rpl_semi_sync_slave|rpl_semi_sync_replica
#                $3=soname semisync_slave.so|semisync_replica.so
try_install_semisync_plugin() {
  local host="$1" plugin="$2" soname="$3"
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${host}" -P "${MASTER_PORT}" \
    -uroot -e "INSTALL PLUGIN ${plugin} SONAME '${soname}';" >/dev/null 2>&1
}

enable_semisync_on_replica() {
  local replica="$1"
  local plugin soname variable

  # ① 探测：plugin_dir（仅用于日志留痕）+ 已安装插件 + 已暴露变量
  local plugin_dir
  plugin_dir="$(MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${replica}" \
    -P "${MASTER_PORT}" -uroot --batch --skip-column-names -e "SELECT @@plugin_dir;" 2>/dev/null || true)"
  plugin="$(probe_installed_semisync_plugin "${replica}" || true)"
  variable="$(probe_semisync_variable "${replica}" || true)"

  if [ -z "${plugin}" ]; then
    # ② 未安装 → 按裁定顺序尝试安装：旧术语 semisync_slave.so 优先，新术语兜底
    if try_install_semisync_plugin "${replica}" rpl_semi_sync_slave semisync_slave.so; then
      plugin="rpl_semi_sync_slave"
    elif try_install_semisync_plugin "${replica}" rpl_semi_sync_replica semisync_replica.so; then
      plugin="rpl_semi_sync_replica"
    fi
  fi

  if [ -z "${plugin}" ]; then
    # ③ 未命中 → 显式 WARNING 并继续（复制以异步模式工作，不得让从库起不来）
    warn "从库 ${replica} 未找到半同步插件（plugin_dir=${plugin_dir:-未知}；候选 semisync_slave.so / semisync_replica.so）"
    warn "从库 ${replica} 将以**异步模式**参与复制（源端半同步降级，Rpl_semi_sync_master_status 可能为 OFF）"
    return 0
  fi

  # 变量名与插件名一一对应：rpl_semi_sync_slave → rpl_semi_sync_slave_enabled
  # （已探测到可用变量名时优先采用探测结果）
  if [ -z "${variable}" ]; then
    variable="${plugin}_enabled"
  fi
  if ! MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${replica}" -P "${MASTER_PORT}" \
      -uroot -e "SET GLOBAL ${variable}=1;" >/dev/null 2>&1; then
    warn "从库 ${replica} 已安装半同步插件 ${plugin}，但 ${variable}=1 设置失败（继续，以异步模式工作）"
    return 0
  fi
  log "从库 ${replica} 半同步已启用：插件=${plugin} 变量=${variable}=1（安装于 CHANGE MASTER TO 之前）"
  return 0
}

configure_replica() {
  local replica="$1"
  local user esc_user esc_pwd
  user="$(sql_escape "${REPL_USER}")"
  esc_pwd="$(sql_escape "${REPL_PASSWORD}")"

  log "动作 3：配置从库 ${replica}"

  # ② 动作 2：半同步自适应启用（必须在 CHANGE MASTER TO + START REPLICA 之前完成）
  enable_semisync_on_replica "${replica}"

  # ③ 动作 3：CHANGE MASTER TO + START REPLICA
  #   禁止 MASTER_LOG_FILE / MASTER_LOG_POS（与 MASTER_AUTO_POSITION=1 互斥）。
  #   口令经 stdin 传入，不进 argv / 日志。
  # ★ D-I（MySQL 8.0.46 实测）：复制账号默认认证插件为 caching_sha2_password，
  #   非 TLS 复制链路必须由副本向源端取 RSA 公钥（GET_MASTER_PUBLIC_KEY=1）。
  #   缺该参数 → SHOW REPLICA STATUS 中 Get_Source_public_key=0、IO 线程报
  #   "Authentication requires secure connection"；加上后实测 Get_Source_public_key=1、
  #   Replica_IO_Running=Yes。
  mysql_root "${replica}" <<SQL
CHANGE MASTER TO MASTER_HOST='${MASTER_HOST}', MASTER_PORT=${MASTER_PORT},
  MASTER_USER='${user}', MASTER_PASSWORD='${esc_pwd}',
  MASTER_AUTO_POSITION=1, MASTER_RETRY_COUNT=3600, MASTER_CONNECT_RETRY=10,
  GET_MASTER_PUBLIC_KEY=1;
START REPLICA;
SQL
  log "动作 3 完成：${replica} 已 CHANGE MASTER TO + START REPLICA"
}

# --------------------------------------------------------------------------- #
# 状态读取
# --------------------------------------------------------------------------- #
# replica_status <replica>：输出完整的 SHOW REPLICA STATUS\G 文本
replica_status() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "$1" -P "${MASTER_PORT}" \
    -uroot -e "SHOW REPLICA STATUS\G" 2>/dev/null || true
}

# status_field <status-text> <field-name>：从垂直格式文本中取字段值（兼容新旧变量名）
status_field() {
  local text="$1" name="$2"
  printf '%s\n' "${text}" \
    | sed -n "s/^[[:space:]]*${name}:[[:space:]]*//p" \
    | head -n 1
}

# status_any <status-text> <name1> <name2> ...：取第一个非空的字段值
status_any() {
  local text="$1"; shift
  local name value
  for name in "$@"; do
    value="$(status_field "${text}" "${name}")"
    if [ -n "${value}" ]; then
      printf '%s' "${value}"
      return 0
    fi
  done
  return 1
}

# replica_business_tables <replica>：从库上 36 张业务表 + 台账表的命中数
replica_business_tables() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "$1" -P "${MASTER_PORT}" \
    -uroot -D "${DB_NAME}" --batch --skip-column-names -e "
      SELECT COUNT(*) FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
         AND table_name IN (
           'sys_user','customer','task','verification_record','tpl_template',
           'sys_notification','sys_operation_log',
           'sys_config','threshold_config','threshold_change_log','call_token_ledger',
           'call_session','call_review','unclaimed_call','customer_invalid_touch',
           'pool_return_record','pool_cooldown','manual_ticket','customer_ownership_log',
           'customer_system_tag','tag_dictionary','customer_biz_tag','follow_up',
           'performance_rule','performance_result','performance_recalc_log',
           'performance_adjustment','export_request','export_task','export_audit',
           'dashboard_daily_snapshot',
           'tpl_attachment','tpl_favorite','tpl_change_log','tpl_private_access_grant',
           'tpl_template_migration_snapshot',
           'km_schema_migration');" 2>/dev/null || echo "-1"
}

# replica_ledger_done <replica>：从库台账 DONE 行数
replica_ledger_done() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "$1" -P "${MASTER_PORT}" \
    -uroot -D "${DB_NAME}" --batch --skip-column-names -e \
    "SELECT COUNT(*) FROM km_schema_migration WHERE status = 'DONE';" 2>/dev/null || echo "-1"
}

# master_binlog_position：主库 binlog 位点（失败诊断用）
master_binlog_position() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${MASTER_HOST}" -P "${MASTER_PORT}" \
    -uroot --batch -e "SHOW MASTER STATUS;" 2>/dev/null \
    || MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${MASTER_HOST}" -P "${MASTER_PORT}" \
       -uroot --batch -e "SHOW BINARY LOG STATUS;" 2>/dev/null \
    || printf '(SHOW MASTER STATUS 不可用)\n'
}

# --------------------------------------------------------------------------- #
# 动作 5：打印两台从库的半同步状态 + 主库侧 ACK 客户端数（供 QA 取证，§16.4.6 Q13g）
# --------------------------------------------------------------------------- #
print_semisync_status() {
  local replica
  for replica in ${REPLICA_HOSTS}; do
    printf '\n===== %s :: SHOW STATUS LIKE "Rpl_semi_sync%%" =====\n' "${replica}"
    MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${replica}" -P "${MASTER_PORT}" \
      -uroot -e "SHOW STATUS LIKE 'Rpl_semi_sync%';" 2>/dev/null || printf '(查询失败)\n'
  done
  printf '\n===== %s (主库) :: Rpl_semi_sync_master_clients =====\n' "${MASTER_HOST}"
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql --protocol=tcp -h "${MASTER_HOST}" -P "${MASTER_PORT}" \
    -uroot --batch --skip-column-names -e \
    "SHOW STATUS LIKE 'Rpl_semi_sync_master_clients';" 2>/dev/null || printf '(查询失败)\n'
}

# --------------------------------------------------------------------------- #
# 动作 4：轮询直到两台从库追平
# --------------------------------------------------------------------------- #
wait_replicas_caught_up() {
  local waited=0
  local replica st io sql lag
  while [ "${waited}" -lt "${WAIT_TIMEOUT_SEC}" ]; do
    local all_ok=1
    for replica in ${REPLICA_HOSTS}; do
      st="$(replica_status "${replica}")"
      io="$(status_any "${st}" Replica_IO_Running Slave_IO_Running || true)"
      sql="$(status_any "${st}" Replica_SQL_Running Slave_SQL_Running || true)"
      lag="$(status_any "${st}" Seconds_Behind_Source || true)"
      if [ "${io}" != "Yes" ] || [ "${sql}" != "Yes" ]; then
        all_ok=0
      elif ! [[ "${lag}" =~ ^[0-9]+$ ]] || [ "${lag}" -gt "${MAX_LAG_SEC}" ]; then
        # lag 为 NULL / 非数值（复制尚未建立）同样视为未追平
        all_ok=0
      fi
    done
    if [ "${all_ok}" -eq 1 ]; then
      return 0
    fi
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

# --------------------------------------------------------------------------- #
# 失败诊断：打印两台从库的完整 SHOW REPLICA STATUS\G + 主库 binlog 位点
# --------------------------------------------------------------------------- #
dump_diagnostics() {
  local replica st io sql last_io last_sql
  for replica in ${REPLICA_HOSTS}; do
    # ★ 先摘出四个关键字段（Replica_IO_Running / Replica_SQL_Running /
    #   Last_IO_Error / Last_SQL_Error），让 QA 首轮即可区分
    #   「链路未建立」与「链路已建立但延迟不收敛」两类失败，不必在长文本里翻找。
    st="$(replica_status "${replica}")"
    io="$(status_any "${st}" Replica_IO_Running Slave_IO_Running || true)"
    sql="$(status_any "${st}" Replica_SQL_Running Slave_SQL_Running || true)"
    last_io="$(status_any "${st}" Last_IO_Error || true)"
    last_sql="$(status_any "${st}" Last_SQL_Error || true)"
    printf '\n===== %s :: KEY FIELDS =====\n' "${replica}" >&2
    printf '  Replica_IO_Running : %s\n' "${io:-<empty>}" >&2
    printf '  Replica_SQL_Running: %s\n' "${sql:-<empty>}" >&2
    printf '  Last_IO_Error      : %s\n' "${last_io:-<empty>}" >&2
    printf '  Last_SQL_Error     : %s\n' "${last_sql:-<empty>}" >&2
    # 完整垂直输出仍然保留（含 Get_Source_public_key / Auto_Position / 位点等全部字段）。
    printf '\n===== %s :: SHOW REPLICA STATUS\\G (full) =====\n' "${replica}" >&2
    printf '%s\n' "${st}" >&2
  done
  printf '\n===== %s :: SHOW MASTER STATUS =====\n' "${MASTER_HOST}" >&2
  master_binlog_position >&2
}

# --------------------------------------------------------------------------- #
# 主流程
# --------------------------------------------------------------------------- #
main() {
  log "=== 复制链路编排开始（master=${MASTER_HOST} replicas=${REPLICA_HOSTS}）==="

  wait_master_ready || die "主库 ${MASTER_HOST} 在 ${WAIT_TIMEOUT_SEC}s 内不可达"

  create_repl_account

  local replica
  for replica in ${REPLICA_HOSTS}; do
    configure_replica "${replica}"
  done

  log "动作 4：等待从库追平（最长 ${WAIT_TIMEOUT_SEC}s，延迟阈值 ${MAX_LAG_SEC}s）"
  if ! wait_replicas_caught_up; then
    warn "从库未在 ${WAIT_TIMEOUT_SEC}s 内追平"
    dump_diagnostics
    exit 1
  fi

  # 动作 5：打印半同步状态（供 QA 按 Q13g 取证：Rpl_semi_sync_master_status=ON / clients>=1）
  print_semisync_status
  # 成功出口：打印两台从库的延迟 + 36 表命中数 + 台账 11 行命中数
  for replica in ${REPLICA_HOSTS}; do
    st="$(replica_status "${replica}")"
    lag="$(status_any "${st}" Seconds_Behind_Source || echo '?')"
    io="$(status_any "${st}" Replica_IO_Running Slave_IO_Running || echo '?')"
    sql="$(status_any "${st}" Replica_SQL_Running Slave_SQL_Running || echo '?')"
    tbl="$(replica_business_tables "${replica}")"
    led="$(replica_ledger_done "${replica}")"
    log "从库 ${replica}: IO=${io} SQL=${sql} Seconds_Behind_Source=${lag} 表命中=${tbl}/${EXPECTED_TABLE_COUNT} 台账DONE=${led}/${EXPECTED_LEDGER_DONE}"
    if [ "${tbl}" != "${EXPECTED_TABLE_COUNT}" ] || [ "${led}" != "${EXPECTED_LEDGER_DONE}" ]; then
      warn "从库 ${replica} schema / 台账未追平（表=${tbl} 台账=${led}）"
      dump_diagnostics
      exit 1
    fi
  done

  log "=== 复制链路建立成功：两台从库均已追平主库 ==="
  exit 0
}

main "$@"
