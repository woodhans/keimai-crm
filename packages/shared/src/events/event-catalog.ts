/**
 * 事件目录唯一来源。Redis Pub/Sub channel: km:events。
 * 命名规范 {domain}.{past-tense-action}，全小写点分。
 * 载荷统一 { eventId, eventName, occurredAt, scope, payload }；
 * 消费者以 eventId + 业务唯一键双重去重。
 *
 * V1.0 五个事件原样沿用；V2.1 新增 19 个；CH-13 新增 2 个模板事件。
 * R-B 已废止「回流超限升级」事件，本目录中不存在该条目。
 * 模板事件只有 template.changed 与 template.ownership_transferred 两个，
 * 只读访问不写业务表、不发事件、不进看板，且不存在任何浏览行为埋点。
 */

import type { Role } from '../enums/role.enum';

export const EVENT_CHANNEL = 'km:events' as const;

/**
 * Socket.IO 推送的**固定事件名**。
 *
 * 后端网关把整个事件信封（EventEnvelope）以这个名字广播；消费者须再按
 * 信封里的 `eventName` 分发到具体业务事件（EVENT_NAME.*）。
 *
 * ★ 为什么是固定名而不是直接用 eventName：
 *   信封已含 `eventName` 字段，直接以 eventName 作为 socket 事件名会让
 *   客户端必须订阅全部 26 个事件名才能不漏事件；固定名 + 信封内分发
 *   只需订阅一次。
 *
 * ★ 三端契约单一来源：后端（apps/api 的 events.gateway.ts）与前端
 *   （apps/admin 的 useWsEvent.ts）都从 shared 引用本常量，
 *   禁止任一端硬编码字符串。
 */
export const SOCKET_EVENT_NAME = 'km:event' as const;

export const EVENT_NAME = {
  /** V1.0 沿用，零改动。 */
  TASK_ASSIGNED: 'task.assigned',
  TASK_CONFIRMED: 'task.confirmed',
  IMPORT_FINISHED: 'import.finished',
  VERIFICATION_UPDATED: 'verification.updated',
  NOTICE_CREATED: 'notice.created',

  /** V2.1 新增。 */
  /** CH-53：APP/PC 发起呼叫令牌签发时推送，供同账号 PC 自动打开客户详情。 */
  CALL_DIALING: 'call.dialing',
  CALL_REPORTED: 'call.reported',
  CALL_REVIEWED: 'call.reviewed',
  CALL_UNCLAIMED: 'call.unclaimed',
  THRESHOLD_CHANGED: 'threshold.changed',
  CUSTOMER_CLAIMED: 'customer.claimed',
  CUSTOMER_REASSIGNED: 'customer.reassigned',
  CUSTOMER_RECLAIMED: 'customer.reclaimed',
  POOL_RETURNED: 'pool.returned',
  TAG_BIZ_CHANGED: 'tag.biz_changed',
  TAG_DICT_CHANGED: 'tag.dict_changed',
  FOLLOW_UP_CREATED: 'follow_up.created',
  DASHBOARD_INCREMENT: 'dashboard.increment',
  PERFORMANCE_SETTLED: 'performance.settled',
  PERFORMANCE_RULE_CHANGED: 'performance.rule_changed',
  EXPORT_REQUESTED: 'export.requested',
  EXPORT_APPROVED: 'export.approved',
  EXPORT_FINISHED: 'export.finished',
  EXPORT_EXPIRED: 'export.expired',
  ACCOUNT_DISABLED: 'account.disabled',

  /** CH-13 新增（唯一两个模板事件）。 */
  TEMPLATE_CHANGED: 'template.changed',
  TEMPLATE_OWNERSHIP_TRANSFERRED: 'template.ownership_transferred',
} as const;

export type EventName = (typeof EVENT_NAME)[keyof typeof EVENT_NAME];

export const V1_EVENT_NAMES: readonly EventName[] = [
  EVENT_NAME.TASK_ASSIGNED,
  EVENT_NAME.TASK_CONFIRMED,
  EVENT_NAME.IMPORT_FINISHED,
  EVENT_NAME.VERIFICATION_UPDATED,
  EVENT_NAME.NOTICE_CREATED,
] as const;

export const V21_EVENT_NAMES: readonly EventName[] = [
  EVENT_NAME.CALL_DIALING,
  EVENT_NAME.CALL_REPORTED,
  EVENT_NAME.CALL_REVIEWED,
  EVENT_NAME.CALL_UNCLAIMED,
  EVENT_NAME.THRESHOLD_CHANGED,
  EVENT_NAME.CUSTOMER_CLAIMED,
  EVENT_NAME.CUSTOMER_REASSIGNED,
  EVENT_NAME.CUSTOMER_RECLAIMED,
  EVENT_NAME.POOL_RETURNED,
  EVENT_NAME.TAG_BIZ_CHANGED,
  EVENT_NAME.TAG_DICT_CHANGED,
  EVENT_NAME.FOLLOW_UP_CREATED,
  EVENT_NAME.DASHBOARD_INCREMENT,
  EVENT_NAME.PERFORMANCE_SETTLED,
  EVENT_NAME.PERFORMANCE_RULE_CHANGED,
  EVENT_NAME.EXPORT_REQUESTED,
  EVENT_NAME.EXPORT_APPROVED,
  EVENT_NAME.EXPORT_FINISHED,
  EVENT_NAME.EXPORT_EXPIRED,
  EVENT_NAME.ACCOUNT_DISABLED,
] as const;

export const TEMPLATE_EVENT_NAMES: readonly EventName[] = [
  EVENT_NAME.TEMPLATE_CHANGED,
  EVENT_NAME.TEMPLATE_OWNERSHIP_TRANSFERRED,
] as const;

export const ALL_EVENT_NAMES: readonly EventName[] = [
  ...V1_EVENT_NAMES,
  ...V21_EVENT_NAMES,
  ...TEMPLATE_EVENT_NAMES,
] as const;

export interface EventScope {
  readonly type: 'GLOBAL' | 'DEPT' | 'USER';
  readonly id: number;
}

export interface EventEnvelope<P> {
  readonly eventId: string;
  readonly eventName: EventName;
  /** ISO 8601 +08:00。 */
  readonly occurredAt: string;
  readonly scope: EventScope;
  readonly payload: P;
}

/** CH-53 call.dialing 载荷关键字段；严禁包含明文手机号。 */
export interface CallDialingPayload {
  readonly salesId: number;
  readonly customerId: number;
  readonly callToken: string;
  readonly sourceSim: string | null;
  readonly issuedAt: string;
  readonly manualDial: boolean;
}

/** call.reported 载荷关键字段。 */
export interface CallReportedPayload {
  readonly callSessionId: number;
  readonly salesId: number;
  readonly customerId: number | null;
  readonly isValid: boolean;
  readonly durationSec: number;
  readonly thresholdSnapshotSec: number;
  readonly thresholdLevel: string;
  readonly belongMonth: string;
  readonly direction: string;
  readonly reasonCode: string | null;
  readonly queueType: string;
  readonly confidence: string;
  readonly dialAt: string;
  readonly dedupKey: string;
}

/** threshold.changed 载荷关键字段。 */
export interface ThresholdChangedPayload {
  readonly scopeType: string;
  readonly scopeId: number;
  readonly beforeSec: number | null;
  readonly afterSec: number;
  readonly level: string;
  readonly effectiveFrom: string;
  readonly operatorId: number;
  readonly operatorRole: Role;
  readonly changeReason: string | null;
}

/** template.changed 载荷关键字段。 */
export interface TemplateChangedPayload {
  readonly templateId: number;
  readonly scope: string;
  readonly ownerId: number | null;
  readonly type: string;
  readonly action: string;
  readonly status: string;
  readonly isSystemDefault: boolean;
  readonly version: number;
  readonly changedFields: readonly string[];
  readonly attachmentIds: readonly number[];
}

/** template.ownership_transferred 载荷关键字段（R-D）。 */
export interface TemplateOwnershipTransferredPayload {
  readonly templateId: number;
  readonly originOwnerId: number;
  readonly custodyOwnerId: number;
  readonly transferStatus: string;
  readonly scope: string;
  readonly assigneeId: number | null;
  readonly assigneeRole: Role | null;
  readonly operatorId: number;
  readonly changeReason: string;
  readonly version: number;
  readonly attachmentIds: readonly number[];
}

/** dashboard.increment 载荷关键字段。 */
export interface DashboardIncrementPayload {
  readonly statDate: string;
  readonly scopeType: string;
  readonly scopeId: number;
  readonly metricCode: string;
  readonly delta: number;
  readonly dedupEventId: string;
}

/** account.disabled 载荷关键字段；新增私有模板代管消费者。 */
export interface AccountDisabledPayload {
  readonly userId: number;
  readonly disabledAt: string;
  readonly customerIds: readonly number[];
  readonly templateIds: readonly number[];
  readonly operatorId: number;
}

/** 每个事件对应的载荷类型映射；未逐一声明者使用通用记录类型。 */
export interface EventPayloadMap {
  'call.dialing': CallDialingPayload;
  'call.reported': CallReportedPayload;
  'threshold.changed': ThresholdChangedPayload;
  'template.changed': TemplateChangedPayload;
  'template.ownership_transferred': TemplateOwnershipTransferredPayload;
  'dashboard.increment': DashboardIncrementPayload;
  'account.disabled': AccountDisabledPayload;
}

export type GenericEventPayload = Readonly<Record<string, unknown>>;

/** 生成事件信封；occurredAt 由调用方按 Asia/Shanghai 的 ISO 8601 +08:00 传入。 */
export function createEventEnvelope<P>(
  eventId: string,
  eventName: EventName,
  occurredAt: string,
  scope: EventScope,
  payload: P,
): EventEnvelope<P> {
  return { eventId, eventName, occurredAt, scope, payload };
}

/** 校验事件名是否在白名单中。 */
export function isKnownEventName(value: string): value is EventName {
  return (ALL_EVENT_NAMES as readonly string[]).includes(value);
}

/** 模板事件白名单校验：模板模块只允许这两个事件。 */
export function isTemplateEventName(value: string): boolean {
  return (TEMPLATE_EVENT_NAMES as readonly string[]).includes(value);
}
