/** 公共池状态与 V1.0 兼容枚举。单一来源：本文件。 */

/** V1.0 客户状态，原样保留，不改写。 */
export const CUSTOMER_STATUS_V1 = {
  PENDING: 'PENDING',
  ASSIGNED: 'ASSIGNED',
  CONFIRMED: 'CONFIRMED',
  VERIFING: 'VERIFING',
  PASSED: 'PASSED',
  REJECTED: 'REJECTED',
  TIMEOUT: 'TIMEOUT',
  INVALID: 'INVALID',
} as const;
export type CustomerStatusV1 = (typeof CUSTOMER_STATUS_V1)[keyof typeof CUSTOMER_STATUS_V1];

/** V2.1 追加状态，与 V1.0 并存，由独立的 pool_status 承载。 */
export const CUSTOMER_STATUS_V2 = {
  POOL: 'POOL',
  RETURNED: 'RETURNED',
  MANUAL: 'MANUAL',
  ARCHIVED: 'ARCHIVED',
  FROZEN: 'FROZEN',
} as const;
export type CustomerStatusV2 = (typeof CUSTOMER_STATUS_V2)[keyof typeof CUSTOMER_STATUS_V2];

/**
 * 公共池维度独立状态。PENDING 表示从未被分配。
 * 该字段不覆写 V1.0 的 customer.status，查询层合并、写入层各自独立。
 */
export const POOL_STATUS = {
  PENDING: 'PENDING',
  POOL: 'POOL',
  RETURNED: 'RETURNED',
  ASSIGNED: 'ASSIGNED',
  MANUAL: 'MANUAL',
  ARCHIVED: 'ARCHIVED',
  FROZEN: 'FROZEN',
} as const;
export type PoolStatus = (typeof POOL_STATUS)[keyof typeof POOL_STATUS];

/** V1.0 任务状态，零改动。 */
export const TASK_STATUS = {
  WAIT_CONFIRM: 'WAIT_CONFIRM',
  DOING: 'DOING',
  DONE: 'DONE',
  RECYCLED: 'RECYCLED',
} as const;
export type TaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];

/** V1.0 验证三态 + 进行中，零改动。 */
export const VERIFY_STATUS = {
  PENDING: 'PENDING',
  PASSED: 'PASSED',
  REJECTED: 'REJECTED',
  TIMEOUT: 'TIMEOUT',
} as const;
export type VerifyStatus = (typeof VERIFY_STATUS)[keyof typeof VERIFY_STATUS];

export const RESULT_SOURCE = {
  MANUAL: 'MANUAL',
  AUTO_NOTIFY: 'AUTO_NOTIFY',
  TIMEOUT_SCHEDULER: 'TIMEOUT_SCHEDULER',
} as const;
export type ResultSource = (typeof RESULT_SOURCE)[keyof typeof RESULT_SOURCE];

export const MANUAL_TICKET_STATUS = {
  OPEN: 'OPEN',
  PROCESSING: 'PROCESSING',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
} as const;
export type ManualTicketStatus = (typeof MANUAL_TICKET_STATUS)[keyof typeof MANUAL_TICKET_STATUS];

/**
 * R-B：manual_ticket 表保留但本迭代不产生新记录（P2 预留），
 * 超限升级流程与相应事件均已废止。
 */
export const MANUAL_TICKET_GENERATION_ENABLED = false as const;
