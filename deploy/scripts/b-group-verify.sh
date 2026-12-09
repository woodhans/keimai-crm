#!/usr/bin/env bash
# =============================================================================
# KeiMai CRM V2.1 — B 组验收一键脚本
#
# 覆盖 B 组 6 项：
#   migration   容器内 MySQL 8 迁移：initdb.d 自动执行（基线 + 入口）+ 保序 +
#               36 张业务表 / 台账 11 行核对 + Q12「重跑入口被干净拒绝且状态零变化」
#   ddl         staging DDL 评审：SHOW CREATE TABLE + information_schema 抽查
#   sha2        V1.0 三条模板迁移前后逐字比对
#   rollback    回滚演练：CALL km_rollback_v1_templates + 幂等重跑
#   replication 主从复制建立/同步确认 + Redis Sentinel failover
#   ci          .gitlab-ci.yml 各 stage 命令的本地等价执行
#
# 用法：
#   bash deploy/scripts/b-group-verify.sh migration
#   bash deploy/scripts/b-group-verify.sh ddl sha2
#   bash deploy/scripts/b-group-verify.sh all
#
# 约束：
#   * 本脚本随代码库交付但不随构建自动执行；需 Docker 引擎就绪后由主理人派单运行。
#   * 幂等、可重复；单项中途失败即停并打印已完成项与汇总。
#   * 绝不打印任何密钥明文：.env 只经 env_get 读取，不 cat、不 echo、不 xtrace。
#   * 结束时打印 PASS / FAIL / BLOCKED 汇总。
#
# 退出码：0 = 全部 PASS；1 = 存在 FAIL；2 = 无 FAIL 但存在 BLOCKED；3 = 参数错误
# =============================================================================

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

COMPOSE_FILE="${REPO_ROOT}/docker-compose.yml"
ENV_FILE="${REPO_ROOT}/.env"
MIGRATION_DIR="${REPO_ROOT}/apps/api/src/migrations"
INIT_ENTRY="${REPO_ROOT}/deploy/mysql/init/01_keimai_migrations.sql"
BASELINE_FILE="${REPO_ROOT}/deploy/mysql/init/00_v1_baseline.sql"
DB_CONFIG="${REPO_ROOT}/apps/api/src/config/database.config.ts"
MOBILE_DIR="${REPO_ROOT}/mobile"

# §16.4.1：36 张业务表白名单（V1.0 基线 7 + V2.1 新增 24 + V2.1.1 模板模块 5）。
# 「32 张表」的说法已作废；权威数字是 36 张业务表 + 1 张台账表 = 37 张 BASE TABLE。
BUSINESS_TABLE_WHITELIST="sys_user customer task verification_record tpl_template sys_notification sys_operation_log sys_config threshold_config threshold_change_log call_token_ledger call_session call_review unclaimed_call customer_invalid_touch pool_return_record pool_cooldown manual_ticket customer_ownership_log customer_system_tag tag_dictionary customer_biz_tag follow_up performance_rule performance_result performance_recalc_log performance_adjustment export_request export_task export_audit dashboard_daily_snapshot tpl_attachment tpl_favorite tpl_change_log tpl_private_access_grant tpl_template_migration_snapshot"

# §16.3.2 / §16.4.3：迁移台账 DONE 行数 = 1 基线 + 11 forward。
EXPECTED_LEDGER_DONE=12
# §16.4.1 Q1b：库内 BASE TABLE 总数 = 36 业务 + 1 台账。
EXPECTED_BASE_TABLES=37

# 迁移批次号与 V1.0 三条模板类型，见 V2.1.1__migrate_v1_templates.sql 头部注释。
BATCH_NO="TPL-V1-MIG-20261112-001"
V1_TEMPLATE_TYPES="VERIFY INTRO INTENT"

OUT_DIR="$(mktemp -d 2>/dev/null || echo "${TMPDIR:-/tmp}/keimai-bgroup-$$")"
mkdir -p "${OUT_DIR}" 2>/dev/null

ITEMS=()
STATUSES=()
NOTES=()
LAST_NOTE=""
MISSING_SERVICES=""
DB_NAME=""
DB_ROOT_PASSWORD=""
REDIS_MASTER_NAME="keimai-master"

# --------------------------------------------------------------------------- #
# 基础输出与判定
# --------------------------------------------------------------------------- #
say()  { printf '%s\n' "$*"; }
step() { printf '  -> %s\n' "$*"; }

# check <描述> <期望> <实际>
check() {
  local desc="$1" expected="$2" actual="$3"
  if [ "${expected}" = "${actual}" ]; then
    say "  [ok]   ${desc} = ${actual}"
    return 0
  fi
  say "  [FAIL] ${desc}: expected=${expected} actual=${actual}"
  LAST_NOTE="${desc} expected=${expected} actual=${actual}"
  return 1
}

blocked() {
  say "  [BLOCKED] $1"
  LAST_NOTE="$1"
  return 2
}

# mark_service_missing <服务名>
# 登记「容器不存在」的前置缺失，供 main() 跳过依赖该服务的分项（判 SKIPPED 而非 PASS）。
mark_service_missing() {
  case " ${MISSING_SERVICES} " in
    *" $1 "*) : ;;
    *) MISSING_SERVICES="${MISSING_SERVICES} $1" ;;
  esac
}

# item_requires_service <分项> <服务名>：该分项是否依赖指定服务。
# 说明：migration 会自行 `docker compose up -d mysql-master`，故不算依赖项；
# ddl / sha2 / rollback / replication 均要求 mysql-master 已在运行。
item_requires_service() {
  case "$2" in
    mysql-master)
      case "$1" in
        ddl|sha2|rollback|replication) return 0 ;;
      esac
      ;;
  esac
  return 1
}

# --------------------------------------------------------------------------- #
# 环境探测
# --------------------------------------------------------------------------- #
# env_get <KEY>：从 .env 读取单个键（按行解析，不 source，避免执行文件内容）。
env_get() {
  [ -f "${ENV_FILE}" ] || return 1
  sed -n "s/^${1}=//p" "${ENV_FILE}" | head -n 1
}

load_db_env() {
  DB_NAME="$(env_get DB_NAME)"
  DB_ROOT_PASSWORD="$(env_get DB_ROOT_PASSWORD)"
  REDIS_MASTER_NAME="$(env_get REDIS_MASTER_NAME)"
  [ -n "${REDIS_MASTER_NAME}" ] || REDIS_MASTER_NAME="keimai-master"
  if [ -z "${DB_NAME}" ] || [ -z "${DB_ROOT_PASSWORD}" ]; then
    blocked "缺少 .env 或 DB_NAME/DB_ROOT_PASSWORD 未配置"
    return 2
  fi
  return 0
}

# require_engine：仅探测 daemon 可用性，不做任何容器操作。
require_engine() {
  if ! command -v docker >/dev/null 2>&1; then
    blocked "未找到 docker CLI"
    return 2
  fi
  if ! docker info >/dev/null 2>&1; then
    blocked "Docker 引擎未就绪（docker info 无法连接 docker API）"
    return 2
  fi
  return 0
}

compose() { docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"; }

# db_query <SQL>：以 TSV（无表头）输出查询结果。
db_query() {
  compose exec -T -e MYSQL_PWD="${DB_ROOT_PASSWORD}" mysql-master \
    mysql -uroot -D "${DB_NAME}" --batch --skip-column-names -e "$1"
}

# topology_mode：判定当前编排拓扑（single=第一期全单实例 / multi=第二期多实例）。
# 显式 DEPLOY_MODE 优先；否则按 compose config --services 是否存在从库/Sentinel 自动判定。
# ★ 拓扑不支持的项一律 BLOCKED，不伪造 PASS、也不判源码 FAIL。
topology_mode() {
  if [ -n "${DEPLOY_MODE:-}" ]; then
    case "${DEPLOY_MODE}" in
      single|multi) printf '%s\n' "${DEPLOY_MODE}"; return ;;
    esac
  fi
  if compose config --services 2>/dev/null \
     | grep -qE '^(mysql-replica-1|mysql-replica-2|mysql-replica-init|redis-sentinel-1)$'; then
    printf 'multi\n'
  else
    printf 'single\n'
  fi
}

# db_exec <SQL>：执行不返回结果集的语句。
db_exec() {
  compose exec -T -e MYSQL_PWD="${DB_ROOT_PASSWORD}" mysql-master \
    mysql -uroot -D "${DB_NAME}" -e "$1" >/dev/null
}

# db_source <文件>：把一个 .sql 整文件喂给 mysql 客户端（支持 DELIMITER 块）。
db_source() {
  compose exec -T -e MYSQL_PWD="${DB_ROOT_PASSWORD}" mysql-master \
    mysql -uroot -D "${DB_NAME}" < "$1"
}

# sentinel_master_addr <哨兵服务名>：返回 Sentinel 认定的主节点地址（主机名或 IP）；读取失败返回空串。
# 注意：redis-cli 默认把数组打印成 "1) \"ip\"\n2) \"port\""，tail -n 1 取到的是**端口行**而非地址，
#       必须在 --raw 模式下取第一行才是真正的地址。
sentinel_master_addr() {
  compose exec -T "$1" redis-cli -p 26379 --raw SENTINEL get-master-addr-by-name "${REDIS_MASTER_NAME}" 2>/dev/null \
    | tr -d '\r' | sed -n '1p'
}

# wait_healthy <服务> <超时秒>
# 区分两类前置失败：
#   * 容器根本不存在        => BLOCKED(2)，立即返回（环境前置未满足，不做无谓空等）
#   * 容器存在但一直不健康 => 保持等待语义，超时判 FAIL(1)（真实不健康）
wait_healthy() {
  local svc="$1" timeout="${2:-180}" waited=0 cid="" st=""
  cid="$(compose ps -q --all "${svc}" 2>/dev/null | head -n 1)"
  if [ -z "${cid}" ]; then
    mark_service_missing "${svc}"
    blocked "服务 ${svc} 未启动（容器不存在），请先 docker compose up -d ${svc}"
    return 2
  fi
  while [ "${waited}" -lt "${timeout}" ]; do
    cid="$(compose ps -q --all "${svc}" 2>/dev/null | head -n 1)"
    if [ -z "${cid}" ]; then
      mark_service_missing "${svc}"
      blocked "服务 ${svc} 容器在等待期间消失，视为未启动"
      return 2
    fi
    st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${cid}" 2>/dev/null)"
    case "${st}" in
      healthy) say "  [ok]   ${svc} 健康检查通过 (${waited}s)"; return 0 ;;
    esac
    sleep 3
    waited=$((waited + 3))
  done
  say "  [FAIL] ${svc} 容器存在但在 ${timeout}s 内未变为 healthy（最后状态=${st}）"
  LAST_NOTE="${svc} 容器存在但健康检查超时 (${timeout}s)"
  return 1
}

# --------------------------------------------------------------------------- #
# 静态核对：initdb.d 入口的 SOURCE 顺序 vs MIGRATION_EXECUTION_ORDER
# （不需要 Docker 引擎，可先跑）
# --------------------------------------------------------------------------- #
static_migration_order() {
  if [ ! -f "${INIT_ENTRY}" ]; then
    say "  [FAIL] 缺少迁移入口 ${INIT_ENTRY}"
    LAST_NOTE="缺少 ${INIT_ENTRY}"
    return 1
  fi

  # 顶层 *.sql 的契约是**集合 + 字母序**（§16.1.2）：基线 00_v1_baseline.sql 必须与
  # 入口 01_keimai_migrations.sql 同在顶层，且基线排在前面（initdb.d 按顶层文件名字母序执行）。
  # 不断言「文件数」：集合断言已隐含「无第三个顶层 .sql」，而数量写死会在有意新增顶层
  # 脚本时误判 —— 新增顶层 .sql 会改变 initdb.d 的执行顺序，本就该显式评审后才放行。
  local top_names
  top_names="$(cd "$(dirname "${INIT_ENTRY}")" && ls -1 ./*.sql 2>/dev/null | sed 's#^\./##' | sort | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
  check "initdb.d 顶层 .sql 文件名（集合 + 字母序）" "00_v1_baseline.sql 01_keimai_migrations.sql" "${top_names}" || return 1
  if [ ! -f "${BASELINE_FILE}" ]; then
    say "  [FAIL] 缺少 V1.0 基线脚本 ${BASELINE_FILE}"
    LAST_NOTE="缺少 ${BASELINE_FILE}"
    return 1
  fi

  # 入口里 SOURCE 的文件序列
  grep -oE '^SOURCE[[:space:]]+[^;]+;' "${INIT_ENTRY}" \
    | sed -E 's#.*/##; s#;$##' > "${OUT_DIR}/source_order.txt"

  # database.config.ts 里 forward=true 的文件序列（按 order 数值排序）
  # §16.6.1（V2.1.3 修订三）：基线**不进** MIGRATION_FILES（它是独立常量
  # BASELINE_MIGRATION_FILE），因此这里解析到的就是 10 条 forward；
  # 仍保留 phase != BASELINE 的过滤作为防御性安全网（若将来有人误把基线塞回清单，
  # 这里会把它排除，从而与 MIGRATION_EXECUTION_ORDER 的口径保持一致）。
  awk '
    BEGIN { ord=""; f=""; fw=""; ph="FORWARD" }
    /order:/  { n=$0; gsub(/[^0-9]/,"",n); ord=n }
    /file:/   { if (match($0, /[A-Za-z0-9._-]+\.sql/)) f=substr($0,RSTART,RLENGTH) }
    /phase:/  { ph = ($0 ~ /BASELINE/) ? "BASELINE" : "FORWARD" }
    /forward:/ { fw=($0 ~ /true/) ? "true" : "false" }
    /^[[:space:]]*\},/ {
        if (ord != "" && f != "" && fw != "") { printf "%s\t%s\t%s\t%s\n", ord, f, fw, ph }
        ord=""; f=""; fw=""; ph="FORWARD"
    }
  ' "${DB_CONFIG}" | sort -k1,1n | awk -F'\t' '$3 == "true" && $4 != "BASELINE" { print $2 }' \
    > "${OUT_DIR}/expected_order.txt"

  local n_src n_exp
  n_src="$(wc -l < "${OUT_DIR}/source_order.txt" | tr -d ' ')"
  n_exp="$(wc -l < "${OUT_DIR}/expected_order.txt" | tr -d ' ')"
  check "SOURCE 行数 == forward 迁移数" "${n_exp}" "${n_src}" || return 1
  check "forward 迁移数（排除 rollback-only）" "10" "${n_exp}" || return 1

  if diff -u "${OUT_DIR}/expected_order.txt" "${OUT_DIR}/source_order.txt" > "${OUT_DIR}/order.diff" 2>&1; then
    say "  [ok]   SOURCE 顺序与 MIGRATION_EXECUTION_ORDER 逐字一致"
  else
    say "  [FAIL] SOURCE 顺序与 MIGRATION_EXECUTION_ORDER 不一致："
    sed -n '1,40p' "${OUT_DIR}/order.diff"
    LAST_NOTE="initdb.d SOURCE 顺序与 MIGRATION_EXECUTION_ORDER 不一致"
    return 1
  fi

  # rollback-only 必须既不在入口里、也仍在源目录里
  if grep -q 'rollback_v1_templates' "${OUT_DIR}/source_order.txt"; then
    say "  [FAIL] rollback-only 脚本被接入了 initdb.d 入口"
    LAST_NOTE="rollback-only 被接入正向入口"
    return 1
  fi
  if [ ! -f "${MIGRATION_DIR}/V2.1.1__rollback_v1_templates.sql" ]; then
    say "  [FAIL] rollback-only 源文件缺失"
    LAST_NOTE="V2.1.1__rollback_v1_templates.sql 缺失"
    return 1
  fi
  say "  [ok]   rollback-only 脚本已排除且源文件保留"
  return 0
}

# --------------------------------------------------------------------------- #
# 1) migration
# --------------------------------------------------------------------------- #
item_migration() {
  say "--- 1a. 静态保序核对（不需要引擎） ---"
  static_migration_order || return $?

  say "--- 1b. 容器内迁移实跑 ---"
  require_engine || return 2
  load_db_env || return 2

  # initdb.d 只在数据卷为空时执行；不显式清卷就会复用旧 schema。
  if [ "${KG_BGROUP_PURGE:-0}" != "1" ]; then
    blocked "initdb.d 仅在空数据卷执行；需 KG_BGROUP_PURGE=1 才执行 docker compose down -v 清卷后重跑"
    return 2
  fi
  step "docker compose down -v（清空数据卷）"
  compose down -v >"${OUT_DIR}/down.log" 2>&1 || {
    say "  [FAIL] docker compose down -v 失败"
    LAST_NOTE="docker compose down -v 失败"
    return 1
  }

  step "启动 mysql-master"
  compose up -d mysql-master >"${OUT_DIR}/up-master.log" 2>&1 || {
    say "  [FAIL] docker compose up -d mysql-master 失败"
    LAST_NOTE="mysql-master 启动失败"
    return 1
  }
  wait_healthy mysql-master 240 || return $?

  # initdb.d 是否真的执行了基线与入口两个文件
  compose logs mysql-master > "${OUT_DIR}/master.log" 2>&1
  if grep -q '01_keimai_migrations.sql' "${OUT_DIR}/master.log"; then
    say "  [ok]   initdb.d 执行了 01_keimai_migrations.sql"
  else
    say "  [FAIL] initdb.d 日志中未见 01_keimai_migrations.sql"
    LAST_NOTE="initdb.d 未执行入口文件（数据卷可能未清空）"
    return 1
  fi
  if grep -q '00_v1_baseline.sql' "${OUT_DIR}/master.log"; then
    say "  [ok]   initdb.d 执行了 00_v1_baseline.sql（V1.0 基线，字母序先于入口）"
  else
    say "  [FAIL] initdb.d 日志中未见 00_v1_baseline.sql（V1.0 基线缺失 → D-C）"
    LAST_NOTE="initdb.d 未执行 V1.0 基线脚本"
    return 1
  fi
  if grep -q 'KM_MIGRATE_OK' "${OUT_DIR}/master.log"; then
    say "  [ok]   迁移链输出 KM_MIGRATE_OK（收尾全局断言全部通过）"
  else
    say "  [FAIL] initdb.d 日志中未见 KM_MIGRATE_OK（收尾全局断言未通过）"
    LAST_NOTE="迁移链未输出 KM_MIGRATE_OK"
    return 1
  fi
  if grep -qiE '\[error\]|ERROR 1[0-9]{3}' "${OUT_DIR}/master.log"; then
    say "  [FAIL] mysql-master 启动日志含 ERROR"
    grep -iE '\[error\]|ERROR 1[0-9]{3}' "${OUT_DIR}/master.log" | head -n 10
    LAST_NOTE="initdb.d 执行日志含 ERROR"
    return 1
  fi

  # 迁移里 CREATE TABLE 的表必须全部存在（含 V1.0 基线脚本）
  local created missing
  # ★ D-L：必须先剥离 SQL 行注释再提取表名。
  #   基线脚本第 62 行有注释「-- 全部 CREATE TABLE IF NOT EXISTS：…」，
  #   直接 grep 会让正则的可选组回溯、把字面量 `if` 当成表名 → 假 FAIL。
  created="$(cat "${MIGRATION_DIR}"/*.sql "${BASELINE_FILE}" \
    | sed 's/--.*$//' \
    | grep -oiE 'CREATE TABLE[[:space:]]+(IF NOT EXISTS[[:space:]]+)?`?[a-z_]+`?' \
    | awk '{print $NF}' | tr -d '`' | tr 'A-Z' 'a-z' | sort -u)"
  missing=""
  for t in ${created}; do
    local n
    n="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_name='${t}';")"
    [ "${n}" = "1" ] || missing="${missing} ${t}"
  done
  if [ -n "${missing}" ]; then
    say "  [FAIL] 迁移声明但库中缺失的表:${missing}"
    LAST_NOTE="缺失表:${missing}"
    return 1
  fi
  say "  [ok]   迁移声明的表全部存在（$(echo ${created} | wc -w | tr -d ' ') 张）"

  # §16.4.1 Q1/Q1b：36 张业务表逐名命中 + BASE TABLE 总数 = 37（36 业务 + 1 台账）
  local missing36 base_total ledger_done
  missing36=""
  for t in ${BUSINESS_TABLE_WHITELIST}; do
    local n
    n="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE' AND table_name='${t}';")"
    [ "${n}" = "1" ] || missing36="${missing36} ${t}"
  done
  if [ -n "${missing36}" ]; then
    say "  [FAIL] §16.4.1 36 张业务表缺失：${missing36}"
    LAST_NOTE="业务表缺失：${missing36}"
    return 1
  fi
  say "  [ok]   §16.4.1 36 张业务表逐名命中"
  base_total="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE';")"
  check "BASE TABLE 总数（36 业务 + 1 台账）" "${EXPECTED_BASE_TABLES}" "${base_total}" || return 1

  # §16.4.3 Q3：迁移台账 DONE 行数 = 12（1 基线 + 11 forward），且不含 rollback-only
  ledger_done="$(db_query "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")"
  check "迁移台账 DONE 行数（1 基线 + 11 forward）" "${EXPECTED_LEDGER_DONE}" "${ledger_done}" || return 1
  local rollback_in_ledger
  rollback_in_ledger="$(db_query "SELECT COUNT(*) FROM km_schema_migration WHERE script_name='V2.1.1__rollback_v1_templates.sql';")"
  check "台账中 rollback-only 脚本行数" "0" "${rollback_in_ledger}" || return 1

  # 种子与快照
  local cfg_cnt tpl_cnt snap_cnt
  cfg_cnt="$(db_query "SELECT COUNT(*) FROM sys_config;")"
  tpl_cnt="$(db_query "SELECT COUNT(*) FROM tpl_template;")"
  snap_cnt="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot WHERE batch_no='${BATCH_NO}';")"
  check "sys_config 种子行数 > 0" "yes" "$([ "${cfg_cnt}" -gt 0 ] && echo yes || echo no)" || return 1
  check "tpl_template 行数 >= 3" "yes" "$([ "${tpl_cnt}" -ge 3 ] && echo yes || echo no)" || return 1
  check "迁移快照行数（batch ${BATCH_NO}）" "3" "${snap_cnt}" || return 1

  # ---------------------------------------------------------------------------
  # Q12（§16.4.5）：重跑入口 = **预期拒绝** + 状态零变化
  #   ① 必须非零退出；② 日志含 KM_MIGRATE_ABORT；③~⑥ 库内状态零变化。
  #   ★ 与旧口径（"重跑成功且快照不变"）相反：前向链**非幂等**，入口 preflight
  #   必须以 KM_MIGRATE_ABORT 干净拒绝（C2/C9）；把「正确的拒绝」判成 FAIL
  #   本身就是验收脚本缺陷（§16.4.5 的 D-H 关联修订）。
  # ★ 四项状态判据**同构**：均为「重跑前取值 → 重跑 → 重跑后取值 → 前后相等」，
  #   不用「重跑后 == 期望常量」的口径（后者把「期望常量」与「零变化」混成一条）。
  # ---------------------------------------------------------------------------
  step "Q12：重跑入口应被干净拒绝（KM_MIGRATE_ABORT）且库内状态零变化"
  local tables_before ledger_before snap_before cfg_before
  tables_before="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE';")"
  ledger_before="$(db_query "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")"
  snap_before="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot WHERE batch_no='${BATCH_NO}';")"
  cfg_before="$(db_query "SELECT COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0;")"
  say "  [info] 重跑前：BASE TABLE=${tables_before} 台账DONE=${ledger_before} 快照=${snap_before} sys_config(GLOBAL)=${cfg_before}"
  local rerun_rc=0
  db_source "${INIT_ENTRY}" >"${OUT_DIR}/rerun.log" 2>&1 || rerun_rc=$?
  if [ "${rerun_rc}" -eq 0 ]; then
    say "  [FAIL] 重跑入口竟返回 0（应被 preflight 干净拒绝）"
    LAST_NOTE="重跑入口未被拒绝（返回 0），违反 C2/C9"
    return 1
  fi
  say "  [ok]   重跑入口非零退出（rc=${rerun_rc}）"
  if grep -q 'KM_MIGRATE_ABORT' "${OUT_DIR}/rerun.log"; then
    say "  [ok]   重跑日志含 KM_MIGRATE_ABORT"
  else
    say "  [FAIL] 重跑日志未见 KM_MIGRATE_ABORT："
    sed -n '1,20p' "${OUT_DIR}/rerun.log"
    LAST_NOTE="重跑入口未以 KM_MIGRATE_ABORT 拒绝"
    return 1
  fi
  local tables_after ledger_after snap_after cfg_after
  tables_after="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE';")"
  ledger_after="$(db_query "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")"
  snap_after="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot WHERE batch_no='${BATCH_NO}';")"
  cfg_after="$(db_query "SELECT COUNT(*) FROM sys_config WHERE scope='GLOBAL' AND scope_id=0;")"
  check "重跑后 BASE TABLE 数不变" "${tables_before}" "${tables_after}" || return 1
  check "重跑后台账 DONE 行数不变" "${ledger_before}" "${ledger_after}" || return 1
  check "重跑后快照行数不变" "${snap_before}" "${snap_after}" || return 1
  check "重跑后 sys_config 全局行数不变" "${cfg_before}" "${cfg_after}" || return 1

  # ★ 预期残留：preflight 过程在库中留 1 个。
  #   原因（§16.3.3）：入口行序 = DROP → CREATE km_migrate_preflight → CALL → DROP；
  #   CALL 内 SIGNAL 中止 ⇒ mysql 客户端「遇错即止」⇒ 其后的 DROP **不执行** ⇒ 过程残留。
  #   这不是缺陷：① 不累积（下次重跑的 DROP 兜住）；② 不影响 item_rollback；
  #     ③ 不影响 healthcheck 的表计数判据；④ 改成内联 SIGNAL 会削弱「先 SELECT 打印
  #     人类可读诊断再 SIGNAL」的诊断能力。
  local residual_preflight residual_rollback
  residual_preflight="$(db_query "SELECT COUNT(*) FROM information_schema.ROUTINES
        WHERE ROUTINE_SCHEMA='${DB_NAME}' AND ROUTINE_NAME='km_migrate_preflight';")"
  residual_rollback="$(db_query "SELECT COUNT(*) FROM information_schema.ROUTINES
        WHERE ROUTINE_SCHEMA='${DB_NAME}' AND ROUTINE_NAME='km_rollback_v1_templates';")"
  check "Q12 预期残留：km_migrate_preflight 过程数（abort 后 DROP 未执行）" "1" "${residual_preflight}" || return 1
  check "Q12 预期残留：km_rollback_v1_templates 过程数" "0" "${residual_rollback}" || return 1
  say "  [info] km_migrate_preflight 残留属**预期状态**（mysql 客户端遇错即止 ⇒ preflight 过程的 DROP 未执行），非缺陷"

  say "  [ok]   migration 项完成"
  return 0
}

# --------------------------------------------------------------------------- #
# 2) ddl
# --------------------------------------------------------------------------- #
item_ddl() {
  require_engine || return 2
  load_db_env || return 2
  wait_healthy mysql-master 240 || return $?

  # 关键表 SHOW CREATE TABLE 留档（写临时目录，不落仓库）
  local t
  for t in call_session tpl_template performance_result sys_config tpl_template_migration_snapshot; do
    if ! db_query "SHOW CREATE TABLE \`${t}\`;" > "${OUT_DIR}/ddl_${t}.tsv" 2>/dev/null; then
      say "  [FAIL] SHOW CREATE TABLE ${t} 失败"
      LAST_NOTE="SHOW CREATE TABLE ${t} 失败"
      return 1
    fi
    say "  [ok]   SHOW CREATE TABLE ${t} 已留档"
  done

  # 唯一索引抽查
  # information_schema.statistics 是「每个索引列一行」：
  #   COUNT(*) 得到的是索引的**列数**（uk_current / uk_month_sales_version 各含 3 列 → 3），
  #   不是索引个数，用它断言 "1" 必然误判 FAIL。
  # 因此：存在性用 COUNT(DISTINCT index_name) 统计索引个数，唯一性单独校验 non_unique=0。
  idx_count() { # idx_count <表> <索引名>：该索引的存在性计数（存在=1，不存在=0）
    db_query "SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
              WHERE table_schema='${DB_NAME}' AND table_name='$1' AND index_name='$2';"
  }
  idx_unique() { # idx_unique <表> <索引名>：该索引的唯一性标记（non_unique=0 即唯一索引）
    db_query "SELECT COUNT(DISTINCT index_name) FROM information_schema.statistics
              WHERE table_schema='${DB_NAME}' AND table_name='$1' AND index_name='$2' AND non_unique=0;"
  }
  local unique_idxs="call_session:uk_dedup call_session:uk_token performance_result:uk_current performance_result:uk_month_sales_version tpl_template:uk_sys_default_per_type"
  local pair tbl idx_name
  for pair in ${unique_idxs}; do
    tbl="${pair%%:*}"
    idx_name="${pair##*:}"
    check "${tbl}.${idx_name} 唯一索引存在" "1" "$(idx_count "${tbl}" "${idx_name}")" || return 1
    check "${tbl}.${idx_name} 为唯一索引（non_unique=0）" "1" "$(idx_unique "${tbl}" "${idx_name}")" || return 1
  done

  # 列抽查
  col_count() { # col_count <表> <列>
    db_query "SELECT COUNT(*) FROM information_schema.columns
              WHERE table_schema='${DB_NAME}' AND table_name='$1' AND column_name='$2';"
  }
  check "call_session.dedup_key 列存在" "1" "$(col_count call_session dedup_key)" || return 1
  check "performance_result.completion_rate 列存在" "1" "$(col_count performance_result completion_rate)" || return 1
  check "performance_result.is_current 列存在" "1" "$(col_count performance_result is_current)" || return 1
  check "tpl_template.scope 列存在" "1" "$(col_count tpl_template scope)" || return 1
  check "tpl_template.is_system_default 列存在" "1" "$(col_count tpl_template is_system_default)" || return 1
  check "tpl_template.owner_id 列存在" "1" "$(col_count tpl_template owner_id)" || return 1

  # 表总量：§16.4.1 Q1b —— 36 张业务表 + 1 张台账表 = 37（不再是「>= 20」的模糊下限）
  local total
  total="$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE';")"
  check "BASE TABLE 数量（36 业务 + 1 台账）" "${EXPECTED_BASE_TABLES}" "${total}" || return 1

  # §16.4.3 Q3：迁移台账 DONE 行数
  local ledger_done
  ledger_done="$(db_query "SELECT COUNT(*) FROM km_schema_migration WHERE status='DONE';")"
  check "迁移台账 DONE 行数" "${EXPECTED_LEDGER_DONE}" "${ledger_done}" || return 1

  # §16.4.3 Q9：物理外键 0
  local fk
  fk="$(db_query "SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA='${DB_NAME}';")"
  check "物理外键数量（设计要求为 0）" "0" "${fk}" || return 1

  say "  [ok]   ddl 项完成（表总数 ${total}）"
  return 0
}

# --------------------------------------------------------------------------- #
# 3) sha2 —— V1.0 三条模板迁移前后逐字比对
# --------------------------------------------------------------------------- #
item_sha2() {
  require_engine || return 2
  load_db_env || return 2
  wait_healthy mysql-master 240 || return $?

  local snap
  snap="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot WHERE batch_no='${BATCH_NO}';")"
  check "快照行数（batch ${BATCH_NO}）" "3" "${snap}" || return 1

  # 内容哈希 / 更新人 / 更新时间 逐字一致（设计 §V2.1.1 校验口径）
  local mismatch
  mismatch="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot s
        JOIN tpl_template t ON t.id = s.template_id
        WHERE s.batch_no='${BATCH_NO}'
          AND ( SHA2(t.content,256) <> s.content_hash
             OR NOT (t.updated_by <=> s.updated_by)
             OR NOT (t.updated_at  <=> s.updated_at)
             OR t.type <> s.type
             OR t.id   <> s.template_id );")"
  check "内容/类型/更新人/更新时间不一致行数" "0" "${mismatch}" || return 1

  # 三类各 1 条公共系统默认行
  local ty cnt ok_all
  ok_all="yes"
  for ty in ${V1_TEMPLATE_TYPES}; do
    cnt="$(db_query "SELECT COUNT(*) FROM tpl_template
          WHERE type='${ty}' AND scope='PUBLIC' AND \`partition\`='GLOBAL'
            AND is_system_default=1 AND status='ENABLED' AND owner_id IS NULL;")"
    say "  [info] type=${ty} 公共系统默认行数=${cnt}"
    [ "${cnt}" = "1" ] || ok_all="no"
  done
  check "三类各恰 1 条公共系统默认行" "yes" "${ok_all}" || return 1

  # 迁移留痕
  local log_cnt
  log_cnt="$(db_query "SELECT COUNT(*) FROM tpl_change_log WHERE action='ROLLBACK' OR action='MIGRATE';")"
  check "tpl_change_log 留痕行数 >= 3" "yes" "$([ "${log_cnt}" -ge 3 ] && echo yes || echo no)" || return 1

  say "  [ok]   sha2 项完成"
  return 0
}

# --------------------------------------------------------------------------- #
# 4) rollback —— 真实回滚 + 幂等重跑
# --------------------------------------------------------------------------- #
item_rollback() {
  require_engine || return 2
  load_db_env || return 2
  wait_healthy mysql-master 240 || return $?

  # 回滚存储过程 km_rollback_v1_templates 是由 rollback-only 脚本自身创建的
  # （database.config.ts 中 forward=false，**不接入** initdb.d 正向入口），
  # 因此回滚演练必须先手工应用一次该脚本，过程才会存在。
  local rollback_script="${MIGRATION_DIR}/V2.1.1__rollback_v1_templates.sql"
  if [ ! -f "${rollback_script}" ]; then
    say "  [FAIL] 缺少 rollback-only 脚本 ${rollback_script}"
    LAST_NOTE="缺少 ${rollback_script}"
    return 1
  fi
  step "手工应用 rollback-only 脚本（仅创建存储过程，不接入正向入口）"
  if ! db_source "${rollback_script}" > "${OUT_DIR}/apply_rollback_script.log" 2>&1; then
    say "  [FAIL] 应用 V2.1.1__rollback_v1_templates.sql 失败"
    sed -n '1,20p' "${OUT_DIR}/apply_rollback_script.log"
    LAST_NOTE="应用 V2.1.1__rollback_v1_templates.sql 失败"
    return 1
  fi

  local proc
  proc="$(db_query "SELECT COUNT(*) FROM information_schema.ROUTINES
        WHERE ROUTINE_SCHEMA='${DB_NAME}' AND ROUTINE_NAME='km_rollback_v1_templates';")"
  check "回滚存储过程存在" "1" "${proc}" || return 1

  # 回滚前留基线：内容哈希 + 更新人/更新时间（逐字必须不变）
  db_query "SELECT t.id, SHA2(t.content,256), t.updated_by, t.updated_at
            FROM tpl_template t JOIN tpl_template_migration_snapshot s ON t.id=s.template_id
            WHERE s.batch_no='${BATCH_NO}' ORDER BY t.id;" > "${OUT_DIR}/before.tsv"
  if [ ! -s "${OUT_DIR}/before.tsv" ]; then
    say "  [FAIL] 回滚前基线为空（迁移可能未执行）"
    LAST_NOTE="回滚前基线为空"
    return 1
  fi

  say "  -> CALL km_rollback_v1_templates('${BATCH_NO}', 1)"
  if ! db_exec "CALL km_rollback_v1_templates('${BATCH_NO}', 1);" > "${OUT_DIR}/rollback.log" 2>&1; then
    say "  [FAIL] 回滚调用失败"
    sed -n '1,20p' "${OUT_DIR}/rollback.log"
    LAST_NOTE="CALL km_rollback_v1_templates 失败"
    return 1
  fi

  # 回滚后：正文与更新元数据必须逐字不变
  db_query "SELECT t.id, SHA2(t.content,256), t.updated_by, t.updated_at
            FROM tpl_template t JOIN tpl_template_migration_snapshot s ON t.id=s.template_id
            WHERE s.batch_no='${BATCH_NO}' ORDER BY t.id;" > "${OUT_DIR}/after_rollback.tsv"
  if diff -u "${OUT_DIR}/before.tsv" "${OUT_DIR}/after_rollback.tsv" > "${OUT_DIR}/rollback.diff" 2>&1; then
    say "  [ok]   回滚后 正文/更新人/更新时间 逐字不变"
  else
    say "  [FAIL] 回滚改写了正文或更新元数据："
    sed -n '1,20p' "${OUT_DIR}/rollback.diff"
    LAST_NOTE="回滚改写了正文或更新元数据"
    return 1
  fi

  # 回滚留痕
  local rb
  rb="$(db_query "SELECT COUNT(*) FROM sys_operation_log WHERE action='TEMPLATE_MIGRATE_ROLLBACK';")"
  check "sys_operation_log 回滚留痕行数 >= 1" "yes" "$([ "${rb}" -ge 1 ] && echo yes || echo no)" || return 1

  # 幂等重跑正向迁移
  say "  -> 重跑 V2.1.1__migrate_v1_templates.sql"
  if ! db_source "${MIGRATION_DIR}/V2.1.1__migrate_v1_templates.sql" > "${OUT_DIR}/rerun_migrate.log" 2>&1; then
    say "  [FAIL] 重跑正向迁移失败"
    sed -n '1,20p' "${OUT_DIR}/rerun_migrate.log"
    LAST_NOTE="重跑正向迁移失败"
    return 1
  fi
  local mismatch2
  mismatch2="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot s
        JOIN tpl_template t ON t.id = s.template_id
        WHERE s.batch_no='${BATCH_NO}'
          AND ( SHA2(t.content,256) <> s.content_hash
             OR NOT (t.updated_by <=> s.updated_by)
             OR NOT (t.updated_at  <=> s.updated_at) );")"
  check "重跑后内容/元数据不一致行数" "0" "${mismatch2}" || return 1

  local snap2
  snap2="$(db_query "SELECT COUNT(*) FROM tpl_template_migration_snapshot WHERE batch_no='${BATCH_NO}';")"
  check "重跑后快照行数不变（幂等）" "3" "${snap2}" || return 1

  say "  [ok]   rollback 项完成"
  return 0
}

# --------------------------------------------------------------------------- #
# 5) replication —— 主从复制 + Sentinel failover
# --------------------------------------------------------------------------- #
item_replication() {
  require_engine || return 2
  load_db_env || return 2
  # ★ 拓扑适配：第一期单实例无 MySQL 从库 / Redis Sentinel，复制项记 BLOCKED。
  local topo
  topo="$(topology_mode)"
  if [ "${topo}" = "single" ]; then
    blocked "第一期单实例拓扑不支持 MySQL 从库 / Redis Sentinel 复制链路，第二期恢复"
    return 2
  fi

  step "启动 MySQL 主从 + Redis 主从与哨兵"
  compose up -d mysql-master mysql-replica-1 mysql-replica-2 \
    redis-master redis-replica-1 redis-replica-2 \
    redis-sentinel-1 redis-sentinel-2 redis-sentinel-3 \
    > "${OUT_DIR}/up_repl.log" 2>&1 || {
      say "  [FAIL] 启动主从/哨兵失败"
      LAST_NOTE="启动主从/哨兵失败"
      return 1
    }
  wait_healthy mysql-master 240 || return $?

  # §16.2.2：复制链路由仓库内的 mysql-replica-init 一次性编排服务建立
  #   （E-3 的正解：链路不再依赖「人工记得执行」）。
  #   该服务的 depends_on 含主库「含迁移完整性判据的 healthcheck」+ 两台从库 service_healthy，
  #   因此 compose up 会自动等到前置就绪再启动它；本项断言它 exit 0。
  step "启动 mysql-replica-init（建立复制链路）"
  compose up -d mysql-replica-init > "${OUT_DIR}/up_replica_init.log" 2>&1 || {
    say "  [FAIL] 启动 mysql-replica-init 失败"
    sed -n '1,20p' "${OUT_DIR}/up_replica_init.log"
    LAST_NOTE="启动 mysql-replica-init 失败"
    return 1
  }
  local init_cid init_rc
  init_cid="$(compose ps -q --all mysql-replica-init 2>/dev/null | head -n 1)"
  init_rc=""
  if [ -n "${init_cid}" ]; then
    # ★ D-K：运行中容器的 .State.ExitCode 恒为 0（假 PASS，会掩盖建链失败），
    #   必须 docker wait 等它真正结束再取退出码。
    init_rc="$(docker wait "${init_cid}" 2>/dev/null || true)"
  fi
  compose logs mysql-replica-init > "${OUT_DIR}/replica_init.log" 2>&1 || true
  if [ "${init_rc}" = "0" ]; then
    say "  [ok]   mysql-replica-init 执行成功（exit 0）"
  else
    say "  [FAIL] mysql-replica-init 未成功退出（exit=${init_rc:-容器不存在}）"
    sed -n '1,40p' "${OUT_DIR}/replica_init.log"
    LAST_NOTE="mysql-replica-init 退出码=${init_rc:-容器不存在}"
    return 1
  fi

  # D-B 回归：主库半同步开关必须为 ON。
  # compose 侧用 --plugin-load-add=semisync_master.so 加载插件、再 SET GLOBAL 打开开关；
  # 这里幂等地再开一次，使断言不依赖健康检查触发的时间点。
  # 变量名在 MySQL 8.0.26 起新增 rpl_semi_sync_source_enabled（master 名为兼容别名），两个都认。
  db_exec "SET GLOBAL rpl_semi_sync_master_enabled=1;" >"${OUT_DIR}/semisync_enable.log" 2>&1 \
    || db_exec "SET GLOBAL rpl_semi_sync_source_enabled=1;" >>"${OUT_DIR}/semisync_enable.log" 2>&1 || true
  local semi semi_src
  semi="$(db_query "SELECT VARIABLE_VALUE FROM performance_schema.global_variables
             WHERE VARIABLE_NAME='rpl_semi_sync_master_enabled';")"
  semi_src="$(db_query "SELECT VARIABLE_VALUE FROM performance_schema.global_variables
             WHERE VARIABLE_NAME='rpl_semi_sync_source_enabled';")"
  if [ "${semi}" = "ON" ] || [ "${semi_src}" = "ON" ]; then
    say "  [ok]   主库半同步开关已开启（rpl_semi_sync_master_enabled=${semi:-N/A} / rpl_semi_sync_source_enabled=${semi_src:-N/A}）"
  else
    say "  [FAIL] 主库半同步开关未开启（rpl_semi_sync_master_enabled=${semi:-未加载} / rpl_semi_sync_source_enabled=${semi_src:-未加载}）"
    sed -n '1,10p' "${OUT_DIR}/semisync_enable.log"
    LAST_NOTE="主库半同步开关未开启"
    return 1
  fi

  # 复制链路（MySQL 8.0.22+ 用 REPLICA，旧版用 SLAVE，两者都接受）
  local rep
  for rep in mysql-replica-1 mysql-replica-2; do
    compose exec -T -e MYSQL_PWD="${DB_ROOT_PASSWORD}" "${rep}" \
      mysql -uroot --batch -e "SHOW REPLICA STATUS\G" > "${OUT_DIR}/${rep}.txt" 2>&1
    # ★ D-K：显式摘出三字段（可观测性），并新增 Last_IO_Error 为空的硬判据。
    #   完整 SHOW REPLICA STATUS\G 仍保留在 ${OUT_DIR}/${rep}.txt。
    local io_state sql_state last_err
    io_state="$(grep -m1 -E '^[[:space:]]*(Replica_IO_Running|Slave_IO_Running):' "${OUT_DIR}/${rep}.txt" | sed -E 's/^[^:]*:[[:space:]]*//' | tr -d '\r')"
    sql_state="$(grep -m1 -E '^[[:space:]]*(Replica_SQL_Running|Slave_SQL_Running):' "${OUT_DIR}/${rep}.txt" | sed -E 's/^[^:]*:[[:space:]]*//' | tr -d '\r')"
    last_err="$(grep -m1 -E '^[[:space:]]*Last_IO_Error:' "${OUT_DIR}/${rep}.txt" | sed -E 's/^[[:space:]]*Last_IO_Error:[[:space:]]*//' | tr -d '\r' | sed -E 's/((BY|PASSWORD)[= ]+)[^ ]+/\1<redacted>/Ig')"
    say "  [info] ${rep}: Replica_IO_Running=${io_state:-空} / Replica_SQL_Running=${sql_state:-空} / Last_IO_Error=${last_err:-空}"
    if [ "${io_state}" = "Yes" ] && [ "${sql_state}" = "Yes" ] && [ -z "${last_err}" ]; then
      say "  [ok]   ${rep} IO/SQL 线程均 Running 且 Last_IO_Error 为空"
    else
      say "  [FAIL] ${rep} 复制未运行（IO=${io_state:-空} SQL=${sql_state:-空} Last_IO_Error=${last_err:-空}）："
      grep -E '(Replica_IO_Running|Slave_IO_Running|Replica_SQL_Running|Slave_SQL_Running|Last_IO_Errno|Last_IO_Error|Last_SQL_Error)' \
        "${OUT_DIR}/${rep}.txt" | head -n 12
      LAST_NOTE="${rep} 复制未运行（IO=${io_state:-空} SQL=${sql_state:-空} Last_IO_Error=${last_err:-空}）"
      return 1
    fi
  done

  # §16.4.6 Q13g：半同步**真正生效**（防止「半同步开着但已静默降级为异步」）
  #   主库：Rpl_semi_sync_master_status = ON
  #         Rpl_semi_sync_master_clients ≥ 1
  #         Rpl_semi_sync_master_no_tx = 0（★ 带归因，见下）
  #   从库：Rpl_semi_sync_slave_status = ON
  # ★ 官方口径（勿用旧表述）：源端在 rpl_semi_sync_master_timeout（单位毫秒，默认 10000）
  #   内未收到 ACK ⇒ **那一笔事务降级为异步**（no_tx +1），随后源端**持续运行在异步模式**。
  #   真实风险是「静默降级」让数据丢失风险回归，而非持续拖慢每个写事务。
  # ★ no_tx 是**全局累计计数器且无重置手段**（FLUSH STATUS 只重置会话级状态量）。
  #   因此观测到 >0 时**不直接判 FAIL**，必须按下列口径归因后再定级：
  #     ① 「半同步启用时刻」 = 主库 healthcheck 首次 SET GLOBAL 成功的时间
  #        （docker inspect keimai-mysql-master --format '{{json .State.Health.Log}}' 取时间戳）
  #     ② 「复制链建立时刻」 = mysql-replica-init 的 START REPLICA 成功的时间
  #        （docker logs keimai-mysql-replica-init 取时间戳）
  #   若 no_tx 的产生窗口落在「半同步 ON ~ 副本注册」窗口内 → 真实缺陷（ROUTE: Engineer）；
  #   落在窗口之外 → 另行归因，**不得直接判 FAIL**。
  local db_status semi_status semi_clients semi_no_tx
  db_status() { # db_status <Status 变量名>：取 SHOW STATUS LIKE 的值（无该变量则空串）
    db_query "SHOW STATUS LIKE '$1';" | awk -F'\t' '{print $2}' | head -n 1
  }
  semi_status="$(db_status Rpl_semi_sync_master_status || true)"
  semi_clients="$(db_status Rpl_semi_sync_master_clients || true)"
  semi_no_tx="$(db_status Rpl_semi_sync_master_no_tx || true)"
  check "主库 Rpl_semi_sync_master_status" "ON" "${semi_status:-未加载}" || return 1
  if [ -n "${semi_clients}" ] && [ "${semi_clients}" -ge 1 ] 2>/dev/null; then
    say "  [ok]   主库 Rpl_semi_sync_master_clients = ${semi_clients}（≥1，已有半同步副本注册）"
  else
    say "  [FAIL] 主库 Rpl_semi_sync_master_clients 不可用或 <1（读到：${semi_clients:-空}）"
    LAST_NOTE="主库无半同步副本注册（clients=${semi_clients:-空}）"
    return 1
  fi
  if [ "${semi_no_tx}" = "0" ]; then
    say "  [ok]   主库 Rpl_semi_sync_master_no_tx = 0（无静默异步降级）"
  else
    say "  [WARN] 主库 Rpl_semi_sync_master_no_tx = ${semi_no_tx:-空}（>0 需归因，**不直接判 FAIL**）"
    say "         归因口径：取 ①「半同步启用时刻」= keimai-mysql-master 的 .State.Health.Log 首次 SET GLOBAL 成功时间戳；"
    say "                   ②「复制链建立时刻」= keimai-mysql-replica-init 的 START REPLICA 成功时间戳；"
    say "                   no_tx 落在「半同步 ON ~ 副本注册」窗口内 → 真实缺陷（ROUTE: Engineer）；窗口之外 → 另行归因。"
  fi
  for rep in mysql-replica-1 mysql-replica-2; do
    local slave_status
    slave_status="$(compose exec -T -e MYSQL_PWD="${DB_ROOT_PASSWORD}" "${rep}" \
      mysql -uroot --batch --skip-column-names -e "SHOW STATUS LIKE 'Rpl_semi_sync_slave_status';" 2>/dev/null \
      | awk -F'\t' '{print $2}' | head -n 1)"
    check "${rep} Rpl_semi_sync_slave_status" "ON" "${slave_status:-未安装/未启用}" || return 1
  done

  # 哨兵认主（--raw 取第一行才是地址；兼容 Sentinel 返回主机名或 IP 两种形态）
  compose exec -T redis-sentinel-1 redis-cli -p 26379 --raw SENTINEL get-master-addr-by-name "${REDIS_MASTER_NAME}" \
    > "${OUT_DIR}/sentinel_master.txt" 2>&1
  local master_addr master_cid master_ip
  master_addr="$(sentinel_master_addr redis-sentinel-1)"
  master_cid="$(compose ps -q --all redis-master 2>/dev/null | head -n 1)"
  master_ip=""
  if [ -n "${master_cid}" ]; then
    master_ip="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "${master_cid}" 2>/dev/null | tr -d ' ')"
  fi
  if [ "${master_addr}" = "redis-master" ] || { [ -n "${master_ip}" ] && [ "${master_addr}" = "${master_ip}" ]; }; then
    say "  [ok]   Sentinel 认定主节点为 ${master_addr}"
  else
    say "  [FAIL] Sentinel 未认定 ${REDIS_MASTER_NAME}（读到：${master_addr:-空}）"
    sed -n '1,10p' "${OUT_DIR}/sentinel_master.txt"
    LAST_NOTE="Sentinel 未认定主节点"
    return 1
  fi

  # failover：用 docker pause 注入「主节点失联但容器仍在」的真实故障。
  # 不用 docker stop：stop 会摘掉 Docker DNS 别名，哨兵定位不到从节点，
  # 实测触发 -failover-abort-no-good-slave（135~149s 仍未切换）；
  # pause 保留容器身份与 DNS，实测 33s 完成 +switch-master。
  local orig_master
  orig_master="$(sentinel_master_addr redis-sentinel-1)"
  if [ -z "${orig_master}" ]; then
    say "  [FAIL] 读取故障前的 Sentinel 主节点地址失败"
    LAST_NOTE="读取 Sentinel 主节点地址失败"
    return 1
  fi
  say "  -> 触发 Sentinel failover（pause redis-master，原主=${orig_master}）"
  compose pause redis-master > "${OUT_DIR}/pause_master.log" 2>&1 || {
    say "  [FAIL] pause redis-master 失败"
    sed -n '1,10p' "${OUT_DIR}/pause_master.log"
    LAST_NOTE="pause redis-master 失败"
    return 1
  }
  local new_master="" waited=0
  while [ "${waited}" -lt 90 ]; do
    new_master="$(sentinel_master_addr redis-sentinel-1)"
    if [ -n "${new_master}" ] && [ "${new_master}" != "${orig_master}" ]; then
      break
    fi
    sleep 5
    waited=$((waited + 5))
  done
  compose unpause redis-master > "${OUT_DIR}/unpause_master.log" 2>&1
  if [ -n "${new_master}" ] && [ "${new_master}" != "${orig_master}" ]; then
    say "  [ok]   Sentinel failover 完成：新主=${new_master}（原主=${orig_master}，用时 ${waited}s）"
  else
    say "  [FAIL] Sentinel failover 未在 90s 内完成（原主=${orig_master}，当前=${new_master:-空}）"
    compose logs redis-sentinel-1 2>&1 | grep -E '\+switch-master|\-failover|\+sdown|\+odown' | tail -n 20
    LAST_NOTE="Sentinel failover 超时"
    return 1
  fi

  say "  [ok]   replication 项完成"
  return 0
}

# --------------------------------------------------------------------------- #
# 6) ci —— .gitlab-ci.yml 各 stage 的本地等价执行
# --------------------------------------------------------------------------- #
item_ci() {
  require_engine || return 2

  local failed=0
  say "--- 6a. .gitlab-ci.yml stage 命令本地等价执行 ---"

  if [ -d "${REPO_ROOT}/node_modules" ]; then
    say "  [info] node_modules 已存在，跳过 pnpm install --frozen-lockfile（CI 中会执行）"
  else
    step "pnpm install --frozen-lockfile"
    ( cd "${REPO_ROOT}" && pnpm install --frozen-lockfile ) > "${OUT_DIR}/pnpm_install.log" 2>&1 \
      || { say "  [FAIL] pnpm install --frozen-lockfile 失败"; failed=1; }
  fi

  ci_run() { # ci_run <标签> <命令...>
    local label="$1"; shift
    step "${label}"
    if ( cd "${REPO_ROOT}" && "$@" ) > "${OUT_DIR}/ci_${label}.log" 2>&1; then
      say "  [ok]   ${label} 通过"
    else
      say "  [FAIL] ${label} 失败，日志：${OUT_DIR}/ci_${label}.log"
      failed=1
    fi
  }

  ci_run "ts_lint"            pnpm lint
  ci_run "prettier_check"     pnpm exec prettier --check "{apps,packages}/**/*.{ts,tsx,json,md}"
  ci_run "ts_typecheck"       pnpm typecheck
  ci_run "ts_unit_test"       pnpm test
  ci_run "ts_build"           pnpm build
  ci_run "compose_config"     docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" config --quiet

  # Android job（等价于 .gitlab-ci.yml 的 android_* 三条命令）
  if [ -x "${MOBILE_DIR}/gradlew" ] || [ -f "${MOBILE_DIR}/gradlew" ]; then
    local jh="${JAVA_HOME:-}"
    if [ -z "${jh}" ] && [ -d "/f/MCLDownload/ext/jre-v64-220420/jdk22" ]; then
      jh="/f/MCLDownload/ext/jre-v64-220420/jdk22"
    fi
    step "android_static_check / android_unit_test / android_build"
    if ( cd "${MOBILE_DIR}" && JAVA_HOME="${jh}" sh gradlew \
          :app:ktlintCheck :app:detekt :app:testDebugUnitTest :app:assembleDebug --console=plain ) \
        > "${OUT_DIR}/ci_android.log" 2>&1; then
      say "  [ok]   gradle 三条任务通过"
    else
      say "  [FAIL] gradle 三条任务失败，日志：${OUT_DIR}/ci_android.log"
      failed=1
    fi
  else
    say "  [info] mobile/gradlew 不存在，跳过 Android 等价执行"
  fi

  if [ "${failed}" -ne 0 ]; then
    LAST_NOTE="CI stage 等价执行存在失败项"
    return 1
  fi

  # GitLab Runner 缺位 → pipeline 绿灯无法在本机闭环，必须报 BLOCKED 而非绿灯。
  if command -v gitlab-runner >/dev/null 2>&1; then
    say "  [ok]   检测到 gitlab-runner，可进一步验证 pipeline"
  else
    blocked "本机无 GitLab Runner，pipeline 绿灯无法闭环；上述为各 stage 命令的本地等价执行结果"
    return 2
  fi
  return 0
}

# --------------------------------------------------------------------------- #
# 调度与汇总
# --------------------------------------------------------------------------- #
ALL_ITEMS="migration ddl sha2 rollback replication ci"

usage() {
  cat <<EOF
用法: bash deploy/scripts/b-group-verify.sh <item> [item...]
可用项: ${ALL_ITEMS}
        all            依次执行全部 6 项（遇 FAIL 即停）
说明:
  * migration 会清空数据卷（docker compose down -v），必须显式设置 KG_BGROUP_PURGE=1
  * 退出码: 0=全 PASS / 1=有 FAIL / 2=无 FAIL 但有 BLOCKED / 3=参数错误
EOF
}

run_item() {
  local name="$1" rc=0
  ITEMS+=("${name}")
  say ""
  say "================================================================"
  say "[${name}] 开始"
  say "================================================================"
  "item_${name}"
  rc=$?
  case "${rc}" in
    0) STATUSES+=("PASS");    NOTES+=("") ;;
    2) STATUSES+=("BLOCKED"); NOTES+=("${LAST_NOTE}") ;;
    *) STATUSES+=("FAIL");    NOTES+=("${LAST_NOTE}") ;;
  esac
  say "[${name}] 结束：${STATUSES[${#STATUSES[@]}-1]}"
  return "${rc}"
}

print_summary() {
  say ""
  say "================================================================"
  say "B 组汇总"
  say "================================================================"
  local i
  for i in "${!ITEMS[@]}"; do
    printf '  %-14s %-9s %s\n' "${ITEMS[$i]}" "${STATUSES[$i]}" "${NOTES[$i]}"
  done
  say "----------------------------------------------------------------"
  local n_fail=0 n_block=0 n_skip=0 n_pass=0
  for i in "${!STATUSES[@]}"; do
    case "${STATUSES[$i]}" in
      FAIL)    n_fail=$((n_fail + 1)) ;;
      BLOCKED) n_block=$((n_block + 1)) ;;
      SKIPPED) n_skip=$((n_skip + 1)) ;;
      PASS)    n_pass=$((n_pass + 1)) ;;
    esac
  done
  say "  合计 ${#ITEMS[@]} 项：PASS=${n_pass} FAIL=${n_fail} BLOCKED=${n_block} SKIPPED=${n_skip}"
  if [ -n "${MISSING_SERVICES# }" ]; then
    say "  需先启动依赖服务再重跑：${MISSING_SERVICES# }（依赖这些服务的分项已判 BLOCKED 或 SKIPPED）"
  fi
  say "  留档目录：${OUT_DIR}（含各步骤日志，不入库）"
  if [ "${n_fail}" -gt 0 ]; then
    return 1
  fi
  if [ "${n_block}" -gt 0 ]; then
    return 2
  fi
  return 0
}

main() {
  if [ "$#" -lt 1 ]; then
    usage
    exit 3
  fi
  case "$1" in
    -h|--help) usage; exit 0 ;;
  esac

  local targets=()
  if [ "$1" = "all" ]; then
    for t in ${ALL_ITEMS}; do targets+=("${t}"); done
  else
    for a in "$@"; do
      case " ${ALL_ITEMS} " in
        *" ${a} "*) targets+=("${a}") ;;
        *) say "未知项：${a}"; usage; exit 3 ;;
      esac
    done
  fi

  local rc=0 t
  for t in "${targets[@]}"; do
    # 前置缺失短路：若本项依赖某个已被判定「容器不存在」的服务，直接计 SKIPPED，
    # 不再进入该项、也不再各自空等超时。
    local skip_reason="" svc
    for svc in ${MISSING_SERVICES}; do
      if item_requires_service "${t}" "${svc}"; then
        skip_reason="前置未满足：${svc} 未启动"
        break
      fi
    done
    if [ -n "${skip_reason}" ]; then
      ITEMS+=("${t}")
      STATUSES+=("SKIPPED")
      NOTES+=("${skip_reason}")
      say ""
      say "[${t}] 跳过：${skip_reason}"
      continue
    fi

    run_item "${t}"
    local item_rc=$?
    if [ "${item_rc}" -eq 1 ]; then
      say ""
      say "!! ${t} 失败，中止后续项。"
      print_summary || true
      exit 1
    fi
  done
  print_summary
  rc=$?
  exit "${rc}"
}

main "$@"
