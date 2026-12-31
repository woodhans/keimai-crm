/** 通话入口的运行时校验：复用 shared zod schema，错误码映射到 shared ERROR_CODE。 */

import {
  APP_CONTRACT,
  ERROR_CODE,
  callNoteRequestSchema,
  callRedialRequestSchema,
  callReportSchema,
  callTokenRequestSchema,
  manualCallTokenRequestSchema,
  type CallNoteRequest,
  type CallRedialRequest,
  type CallReportRequest,
  type CallTokenRequest,
  type Confidence,
  type QueueType,
  type ReviewStatus,
  type ThresholdLevel,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

export interface CallTokenQuery {
  /** CH-49：手动拨号无关联客户时为 null。 */
  readonly customerId: number | null;
  /** CH-50：本次呼叫使用的销售主卡/副卡号码。 */
  readonly sourceSim?: string;
  /** 兼容旧端可传；服务端以所选号码重新计算盲索引，签发时覆盖。 */
  readonly phoneHash?: string;
  /** V2.3：销售指定的被叫号码；不传时沿用第一个号码。 */
  readonly phone?: string;
  /** V2.3：按有效手机号下标（1-based）选号，优先于 phone。 */
  readonly phoneIndex?: number;
  readonly appVersion: string;
  readonly deviceId: string;
  readonly clientRequestId: string;
}

/** 版本号比较：逐段数值比较，缺段按 0 补齐（2.1 < 2.1.0 视为相等）。 */
export function compareVersion(left: string, right: string): number {
  const a = left.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const b = right.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/** 最低 APP 版本门禁：低于 shared APP_CONTRACT.MIN_APP_VERSION → 42207。 */
export function assertAppVersion(version: string): void {
  if (compareVersion(version, APP_CONTRACT.MIN_APP_VERSION) < 0) {
    throw new BizException(ERROR_CODE.APP_VERSION_TOO_LOW);
  }
}

/** Kotlin data class 的可空字段会显式序列化为 null，而 zod .optional() 只接受 undefined。 */
function stripNullFields(body: unknown): unknown {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? Object.fromEntries(
        Object.entries(body as Record<string, unknown>).filter(([, value]) => value !== null),
      )
    : body;
}

export function parseTokenRequest(body: unknown): CallTokenQuery {
  const isManual =
    body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    (body as Record<string, unknown>).customerId === null;
  const normalized = stripNullFields(body);
  const parsed = isManual
    ? manualCallTokenRequestSchema.safeParse(normalized)
    : callTokenRequestSchema.safeParse(normalized);
  if (!parsed.success) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  assertAppVersion((parsed.data as CallTokenRequest).appVersion);
  return {
    ...(parsed.data as CallTokenQuery),
    customerId: isManual ? null : (parsed.data as CallTokenQuery).customerId,
  };
}

export interface ParsedReport {
  readonly report: CallReportRequest;
  readonly body: unknown;
}

export function parseReport(body: unknown): ParsedReport {
  const parsed = callReportSchema.safeParse(stripNullFields(body));
  if (!parsed.success) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  return { report: parsed.data, body };
}

export function parseRedialRequest(body: unknown): CallRedialRequest {
  const parsed = callRedialRequestSchema.safeParse(stripNullFields(body));
  if (!parsed.success) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  assertAppVersion(parsed.data.appVersion);
  return parsed.data;
}

export function parseNoteRequest(body: unknown): CallNoteRequest {
  const parsed = callNoteRequestSchema.safeParse(stripNullFields(body));
  if (!parsed.success) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
  return parsed.data;
}

/** 列表过滤参数，全部由控制器从 query string 显式转换。 */
export interface CallListQuery {
  readonly salesId?: number;
  /** 服务端按角色注入的所辖销售集合；与 salesId 二选一，禁止由前端传入。 */
  readonly salesIds?: readonly number[];
  readonly customerId?: number;
  readonly belongMonth?: string;
  readonly isValid?: number;
  /** CH-54：时间范围（含边界，按 call_date_ms 过滤）。 */
  readonly fromMs?: number;
  readonly toMs?: number;
  readonly limit?: number;
}

/** CH-54：沟通记录统计（与列表同一数据范围与筛选条件）。 */
export interface CallStats {
  readonly total: number;
  readonly valid: number;
  readonly invalid: number;
}

/** GET /calls 最小展示字段：剔除 checksum / dedupKey / phoneHash / deviceId（ISSUE-007）。 */
export interface CallSessionListItem {
  readonly id: number;
  readonly customerId: number | null;
  readonly salesId: number;
  /** CH-54：归属业务员姓名（sys_user.name）。 */
  readonly salesName?: string | null;
  /** CH-50：本次呼叫使用的销售主卡/副卡号码。 */
  readonly sourceSim?: string | null;
  readonly direction: string;
  readonly dialAt: Date;
  readonly callDateMs: number;
  readonly durationSec: number;
  readonly isValid: number;
  readonly thresholdSnapshotSec: number;
  readonly thresholdLevel: ThresholdLevel;
  readonly belongMonth: string;
  readonly reasonCode: string | null;
  readonly queueType: QueueType;
  readonly dataSource: string;
  readonly confidence: Confidence;
  readonly reviewStatus: ReviewStatus;
  readonly isCountedPerformance: number;
  readonly ownershipValid: number;
  /** V2.3：实际拨打号码脱敏串；老记录为 null。 */
  readonly dialedPhoneMask: string | null;
  /** CH-75：实际拨打号码明文（APP 通话记录卡片头部展示）。 */
  readonly dialedPhonePlain?: string | null;
  /** CH-75：客户姓名 / 所属行业 / 客户归属业务员姓名（null 表示公共池）。 */
  readonly customerName?: string | null;
  readonly customerIndustry?: string | null;
  readonly customerOwnerName?: string | null;
  /** CH-56：录音是否已入库，有则提供鉴权播放地址。 */
  readonly hasRecording: boolean;
  readonly recordingUrl: string | null;
  readonly note: string | null;
  readonly noteUpdatedAt: Date | null;
  readonly noteUpdatedBy: number | null;
  readonly reportedAt: Date;
}
