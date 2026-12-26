/**
 * 通话上报 DTO（/calls/token 与 /calls/report 契约）。
 * 字段顺序、命名与 canonical.util.ts / dedup.util.ts 严格一致，
 * JSON Schema 版本见 schemas/call-report.schema.json，供 Gradle 期生成 Kotlin data class。
 *
 * 服务端以 call_token_ledger 台账为权威快照；端侧回带快照只做一致性校验，
 * 不一致返回 40914。dedup_key 唯一键保证重复上报幂等、不二次计入绩效。
 */

import { z } from 'zod';
import {
  CALL_DIRECTION,
  DATA_SOURCE,
  CONFIDENCE,
  REVIEW_STATUS,
  QUEUE_TYPE,
} from '../enums/call.enum';
import { THRESHOLD_LEVEL } from '../enums/threshold.enum';

const directionValues = [
  CALL_DIRECTION.OUTGOING,
  CALL_DIRECTION.INCOMING,
  CALL_DIRECTION.MISSED,
] as const;

const dataSourceValues = [
  DATA_SOURCE.CALLLOG_ANDROID,
  DATA_SOURCE.APP_TIMER_ANDROID,
  DATA_SOURCE.CDR,
] as const;

const confidenceValues = [CONFIDENCE.HIGH, CONFIDENCE.MEDIUM, CONFIDENCE.LOW] as const;

const reviewStatusValues = [
  REVIEW_STATUS.NONE,
  REVIEW_STATUS.PENDING,
  REVIEW_STATUS.PASSED,
  REVIEW_STATUS.REJECTED,
] as const;

const queueTypeValues = [
  QUEUE_TYPE.NORMAL,
  QUEUE_TYPE.EXCLUDED,
  QUEUE_TYPE.EXCEPTION,
  QUEUE_TYPE.PENDING_CLAIM,
] as const;

const levelValues = [THRESHOLD_LEVEL.L1, THRESHOLD_LEVEL.L2, THRESHOLD_LEVEL.L3] as const;

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * 上报宽限期（秒）。
 *
 * 令牌 TTL（默认 300s）只约束「拨打窗口」；端侧只能在通话结束后上报，
 * 而通话本身可能持续到 TTL 之后。若服务端按 activeExpiresAt 硬拦，
 * 超过 5 分钟的长通话（恰好是最有绩效价值的通话）会全部丢数据。
 * 因此上报须在 activeExpiresAt + 宽限期内到达，超出仍按 40913 拒绝。
 */
export const CALL_REPORT_GRACE_SEC = 4 * 60 * 60;

export const callTokenRequestSchema = z.object({
  customerId: z.number().int().positive(),
  /** CH-50：本次呼叫使用的销售主卡/副卡号码（后台绑定），仅留痕不参与拨号鉴权。 */
  sourceSim: z.string().max(20).optional(),
  /**
   * 兼容旧端：端侧若自带盲索引可继续回传，但**服务端一律以 customer.phone_hash 为权威覆盖**，
   * 端侧不得据此伪造上报号码。APP 端不再传该字段（响应里下发权威值）。
   */
  phoneHash: hex64.optional(),
  /** V2.3：销售从多号码中选定的被叫号码；服务端校验其确属该客户。 */
  phone: z.string().max(32).optional(),
  /** V2.3：按有效手机号列表下标（1-based）选号；销售只能看到脱敏号时用这个。 */
  phoneIndex: z.number().int().positive().max(20).optional(),
  appVersion: z.string().min(1).max(16),
  deviceId: z.string().min(1).max(64),
  clientRequestId: z.string().min(1).max(64),
});

/** CH-49：APP 拨号键盘直拨（不关联客户时 customerId=null，被叫号码必填）。 */
export const manualCallTokenRequestSchema = z.object({
  customerId: z.null().optional(),
  phone: z.string().regex(/^1[3-9]\d{9}$/),
  sourceSim: z.string().max(20).optional(),
  appVersion: z.string().min(1).max(16),
  deviceId: z.string().min(1).max(64),
  clientRequestId: z.string().min(1).max(64),
});

export type CallTokenRequest = z.infer<typeof callTokenRequestSchema>;
export type ManualCallTokenRequest = z.infer<typeof manualCallTokenRequestSchema>;

export interface CallTokenResponse {
  readonly callToken: string;
  /** CH-49：本次呼叫关联的客户 ID；手动拨号未命中客户时为 null。 */
  readonly customerId?: number | null;
  /** 拨打用明文手机号：仅签发时一次性下发，服务端同步写 sys_operation_log 留痕。 */
  readonly phone: string;
  /** 权威盲索引（customer.phone_hash）：上报必须原样回带，否则 40913 CALL_TOKEN_INVALID。 */
  readonly phoneHash: string;
  readonly thresholdSnapshotSec: number;
  readonly thresholdLevel: 'L1' | 'L2' | 'L3';
  readonly issuedAt: string;
  readonly activeExpiresAt: string;
  readonly snapshotRetainUntil: string;
  readonly salesNameSnapshot: string;
}

/** canonical 拼接只使用以下十个字段；新增字段不得进入签名链。 */
export const callReportSchema = z.object({
  callToken: z.string().min(1).max(64),
  salesId: z.number().int().positive(),
  /** CH-49 手动拨号未命中客户时为 null；CH-55 兼容显式 null 剥除后缺省的情况。 */
  customerId: z.number().int().positive().nullable().optional().default(null),
  phoneHash: hex64,
  callDateMs: z.number().int().nonnegative(),
  durationSec: z.number().int().nonnegative(),
  direction: z.enum(directionValues),
  dataSource: z.enum(dataSourceValues),
  deviceId: z.string().max(64).default(''),
  offline: z.boolean().default(false),
  dialAt: z.string().min(1),
  belongMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  thresholdSnapshotSec: z.number().int().positive(),
  thresholdLevel: z.enum(levelValues),
  thresholdIssuedAt: z.string().min(1),
  confidence: z.enum(confidenceValues),
  reviewStatus: z.enum(reviewStatusValues).default(REVIEW_STATUS.NONE),
  queueType: z.enum(queueTypeValues).default(QUEUE_TYPE.NORMAL),
  reasonCode: z.string().max(32).nullable().default(null),
  isCountedPerformance: z.boolean().default(false),
  dedupKey: hex64,
  checksum: hex64,
  /** V2.3：实际拨打号码，服务端加密留存以支持通话记录续拨。 */
  dialedPhone: z.string().max(32).optional(),
  reportedAt: z.string().min(1),
  appVersion: z.string().max(16).default(''),
  clientRequestId: z.string().max(64).default(''),
});

export type CallReportRequest = z.infer<typeof callReportSchema>;

/** V2.3：通话记录续拨（重新签发令牌，不返回历史明文）。 */
export const callRedialRequestSchema = z.object({
  /** CH-50：续拨时使用的销售主卡/副卡号码。 */
  sourceSim: z.string().max(20).optional(),
  appVersion: z.string().min(1).max(16),
  deviceId: z.string().min(1).max(64),
  clientRequestId: z.string().min(1).max(64),
});
export type CallRedialRequest = z.infer<typeof callRedialRequestSchema>;

/** V2.3：通话备注；空串表示清空。 */
export const callNoteRequestSchema = z.object({
  note: z.string().max(500),
});
export type CallNoteRequest = z.infer<typeof callNoteRequestSchema>;

export interface CallReportResponse {
  readonly callSessionId: number;
  readonly isValid: boolean;
  readonly thresholdSnapshotSec: number;
  readonly thresholdLevel: 'L1' | 'L2' | 'L3';
  readonly belongMonth: string;
  readonly isDuplicate: boolean;
}
