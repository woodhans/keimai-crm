/**
 * 通话上报：服务端以 call_token_ledger 为权威快照复核端侧回带值。
 * 快照不一致 → 40914；dedup_key 命中 → 幂等返回既有记录，不二次入账；
 * is_valid / is_counted_performance 在首次入账时一次性固化，后续永不重算。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type SelectQueryBuilder } from 'typeorm';
import {
  CALL_DIRECTION,
  CALL_REPORT_GRACE_SEC,
  CALL_TOKEN_STATUS,
  ERROR_CODE,
  ROLE,
  type CallReportRequest,
  type CallReportResponse,
} from '@keimai/shared';
import { AesGcmService } from '../../common/crypto/aes-gcm.service';
import { HmacBlindIndexService } from '../../common/crypto/hmac-blind-index.service';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CustomerEntity } from '../customer/customer.entity';
import { SysUserEntity } from '../user/user.entity';
import { belongMonthOf, judgeCall } from './call-judge.domain';
import { CallRecordingEntity, CallSessionEntity, CallTokenLedgerEntity } from './call.entity';
import type { CallListQuery, CallSessionListItem, CallStats } from './call.dto';

/**
 * 快照比对：阈值与级别逐字比对；issuedAt 按时间戳比对。
 * 允许端侧把 ISO 串解析为 Date/Instant 后再序列化（.800Z ↔ .8Z、Z ↔ +00:00），
 * 但时刻必须完全一致，格式变化不再误判为 40914（ISSUE-006）。
 */
export function snapshotMatches(report: CallReportRequest, token: CallTokenLedgerEntity): boolean {
  const issuedAtMs = Date.parse(report.thresholdIssuedAt);
  return (
    report.thresholdSnapshotSec === token.thresholdSnapshotSec &&
    report.thresholdLevel === token.thresholdLevel &&
    Number.isFinite(issuedAtMs) &&
    issuedAtMs === token.issuedAt.getTime()
  );
}

/** 响应裁剪：列表只外发展示字段，签名/去重/盲索引/设备信息不出库（ISSUE-007）。 */
export interface CallSessionExtra {
  readonly customerName?: string | null;
  readonly customerIndustry?: string | null;
  readonly customerOwnerName?: string | null;
  readonly dialedPhonePlain?: string | null;
}

export function toCallSessionListItem(
  row: CallSessionEntity,
  salesName?: string | null,
  extra?: CallSessionExtra,
): CallSessionListItem {
  return {
    id: row.id,
    customerId: row.customerId,
    salesId: row.salesId,
    salesName: salesName ?? null,
    sourceSim: row.sourceSim ?? null,
    direction: row.direction,
    dialAt: row.dialAt,
    callDateMs: row.callDateMs,
    durationSec: row.durationSec,
    isValid: row.isValid,
    thresholdSnapshotSec: row.thresholdSnapshotSec,
    thresholdLevel: row.thresholdLevel,
    belongMonth: row.belongMonth,
    reasonCode: row.reasonCode,
    queueType: row.queueType,
    dataSource: row.dataSource,
    confidence: row.confidence,
    reviewStatus: row.reviewStatus,
    isCountedPerformance: row.isCountedPerformance,
    ownershipValid: row.ownershipValid,
    dialedPhoneMask: row.dialedPhoneMask,
    dialedPhonePlain: extra?.dialedPhonePlain ?? null,
    customerName: extra?.customerName ?? null,
    customerIndustry: extra?.customerIndustry ?? null,
    customerOwnerName: extra?.customerOwnerName ?? null,
    note: row.note,
    noteUpdatedAt: row.noteUpdatedAt,
  noteUpdatedBy: row.noteUpdatedBy,
  /** CH-56：有录音时提供带鉴权的播放地址。 */
  hasRecording: row.hasRecording === 1,
  recordingUrl: row.hasRecording === 1 ? `/api/v1/calls/${row.id}/recording` : null,
  reportedAt: row.reportedAt,
  };
}

@Injectable()
export class CallReportService {
  constructor(
    @InjectRepository(CallTokenLedgerEntity)
    private readonly tokens: Repository<CallTokenLedgerEntity>,
    @InjectRepository(CallSessionEntity)
    private readonly sessions: Repository<CallSessionEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SysUserEntity)
    private readonly users: Repository<SysUserEntity>,
    private readonly aes: AesGcmService,
    private readonly blind: HmacBlindIndexService,
    @InjectRepository(CallRecordingEntity)
    private readonly recordings?: Repository<CallRecordingEntity>,
  ) {}

  /** CH-56：单通通话录音上限 20MB，音频二进制入 call_recording，call_session 标记 has_recording。 */
  public static readonly MAX_RECORDING_BYTES = 20 * 1024 * 1024;

  /** 首次入账；重复上报只返回既有记录。 */
  public async report(
    payload: CallReportRequest,
    user: AuthenticatedUser,
  ): Promise<CallReportResponse> {
    // 1) 幂等：dedup_key 唯一键命中即返回既有会话，绝不二次计入。
    const duplicate = await this.sessions.findOne({ where: { dedupKey: payload.dedupKey } });
    if (duplicate !== null) {
      return {
        callSessionId: duplicate.id,
        isValid: duplicate.isValid === 1,
        thresholdSnapshotSec: duplicate.thresholdSnapshotSec,
        thresholdLevel: duplicate.thresholdLevel,
        belongMonth: duplicate.belongMonth,
        isDuplicate: true,
      };
    }

    // 2) 令牌合法性：必须存在、ISSUED、本人、在上报宽限期内、号码一致。
    const token = await this.tokens.findOne({ where: { callToken: payload.callToken } });
    if (token === null) throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    if (token.status !== CALL_TOKEN_STATUS.ISSUED) {
      throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    }
    if (token.salesId !== user.id && user.role !== ROLE.ADMIN) {
      throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    }
    // TTL 只约束拨打窗口；通话可持续到 TTL 之后，上报在宽限期内仍有效（见 CALL_REPORT_GRACE_SEC）。
    if (token.activeExpiresAt.getTime() + CALL_REPORT_GRACE_SEC * 1000 < Date.now()) {
      throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    }
    if (token.phoneHash !== payload.phoneHash) {
      throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    }
    // V2.3：新端回带被叫号码时，必须与令牌盲索引一致；老端不回带则跳过。
    const dialedPhone = payload.dialedPhone?.trim() ?? '';
    if (dialedPhone !== '' && this.blind.blindIndex(dialedPhone) !== token.phoneHash) {
      throw new BizException(ERROR_CODE.CALL_TOKEN_INVALID);
    }

    // 3) 权威快照复核：端侧回带值必须与服务端台账逐字一致。
    if (!snapshotMatches(payload, token)) {
      throw new BizException(ERROR_CODE.THRESHOLD_SNAPSHOT_MISMATCH);
    }

    // 4) 归属月按拨号时刻（+08:00）计算，不采信端侧 reportedAt。
    const belongMonth = belongMonthOf(payload.callDateMs);
    if (belongMonth !== payload.belongMonth) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }

    // 5) 一次性判定：用台账快照，不用当前阈值配置（改阈值历史零回溯）。
    // CH-49：手动拨号命中已有客户时以令牌上的权威 customerId 为准，旧端回传 null 也能正确归属。
    const effectiveCustomerId = token.customerId ?? payload.customerId;
    const ownershipValid =
      effectiveCustomerId === null
        ? false
        : (await this.customers.count({
            where: { id: effectiveCustomerId, ownerId: token.salesId },
          })) > 0;
    const judged = judgeCall({
      durationSec: payload.durationSec,
      thresholdSnapshotSec: token.thresholdSnapshotSec,
      queueType: payload.queueType,
      confidence: payload.confidence,
      reviewStatus: payload.reviewStatus,
      ownershipValid,
      missed: payload.direction === CALL_DIRECTION.MISSED,
    });

    const dialAt = new Date(payload.callDateMs);
    const row = this.sessions.create({
      callToken: token.callToken,
      customerId: effectiveCustomerId,
      salesId: token.salesId,
      sourceSim: token.sourceSim ?? null,
      phoneHash: payload.phoneHash,
      dialedPhoneEnc:
        dialedPhone === '' ? null : Buffer.from(this.aes.encrypt(dialedPhone), 'utf8'),
      dialedPhoneMask: dialedPhone === '' ? null : AesGcmService.mask(dialedPhone),
      note: null,
      noteUpdatedAt: null,
      noteUpdatedBy: null,
      direction: payload.direction,
      dialAt,
      callDateMs: payload.callDateMs,
      answerAt: null,
      endAt: null,
      durationSec: payload.durationSec,
      isValid: judged.isValid ? 1 : 0,
      thresholdSnapshotSec: token.thresholdSnapshotSec,
      thresholdLevel: token.thresholdLevel,
      thresholdIssuedAt: token.issuedAt,
      belongMonth,
      reasonCode: judged.reasonCode,
      queueType: payload.queueType,
      dataSource: payload.dataSource,
      confidence: payload.confidence,
      reviewStatus: payload.reviewStatus,
      reviewedBy: null,
      reviewedAt: null,
      isCountedPerformance: judged.isCountedPerformance,
      ownershipValid: ownershipValid ? 1 : 0,
      phoneAccountComponent: null,
      dedupKey: payload.dedupKey,
      checksum: payload.checksum,
      reportedAt: new Date(),
      appVersion: payload.appVersion,
      deviceId: payload.deviceId,
    });

    let saved: CallSessionEntity;
    try {
      saved = await this.sessions.save(row);
    } catch (error) {
      // 并发重复上报落到 uk_dedup / uk_token：按幂等返回既有记录。
      const raced = await this.sessions.findOne({ where: { dedupKey: payload.dedupKey } });
      if (raced !== null) {
        return {
          callSessionId: raced.id,
          isValid: raced.isValid === 1,
          thresholdSnapshotSec: raced.thresholdSnapshotSec,
          thresholdLevel: raced.thresholdLevel,
          belongMonth: raced.belongMonth,
          isDuplicate: true,
        };
      }
      throw error;
    }

    token.status = CALL_TOKEN_STATUS.REPORTED;
    token.usedAt = saved.createdAt;
    await this.tokens.save(token);

    return {
      callSessionId: saved.id,
      isValid: judged.isValid,
      thresholdSnapshotSec: saved.thresholdSnapshotSec,
      thresholdLevel: saved.thresholdLevel,
      belongMonth: saved.belongMonth,
      isDuplicate: false,
    };
  }

  /**
   * 列表：服务端按角色收窄范围，禁止以 query 放大；
   * 返回最小展示 DTO，不外发签名/去重/盲索引/设备信息。
   */
  /**
   * CH-74：拨号键盘输入 11 位手机号后，返回该客户的历史通话明细（含业务员姓名、客户姓名、明文号码、备注）。
   * 按客户 phone_hash 反查客户，沿用 GET /calls 同源角色数据范围；最多 50 条按时间倒序。
   */
  public async historyByPhone(
    phone: string,
    user: AuthenticatedUser,
  ): Promise<readonly {
    readonly id: number;
    readonly salesName: string;
    readonly customerName: string;
    readonly phonePlain: string;
    readonly callDateMs: number;
    readonly durationSec: number;
    readonly note: string | null;
  }[]> {
    const normalized = phone.trim().replace(/[\s-]/g, '');
    if (!/^1[3-9]\d{9}$/.test(normalized)) return [];
    const customer = await this.customers.findOne({
      where: { phoneHash: this.blind.blindIndex(normalized) },
      select: { id: true, name: true },
    });
    if (customer === null) return [];
    const scoped = await this.scopedQuery({ customerId: customer.id }, user);
    if (scoped === null) return [];
    const rows = await this.applyListFilters(this.sessions.createQueryBuilder('s'), scoped)
      .orderBy('s.call_date_ms', 'DESC')
      .take(50)
      .getMany();
    const ids = [...new Set(rows.map((row) => Number(row.salesId)).filter((id) => id > 0))];
    const users = ids.length > 0
      ? await this.users.find({ where: { id: In(ids) }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((u) => [String(u.id), u.name]));
    return rows.map((row) => ({
      id: row.id,
      salesName: names.get(String(row.salesId)) ?? `业务员#${row.salesId}`,
      customerName: customer.name,
      phonePlain: normalized,
      callDateMs: row.callDateMs,
      durationSec: row.durationSec,
      note: row.note,
    }));
  }

  public async list(
    query: CallListQuery,
    user: AuthenticatedUser,
  ): Promise<readonly CallSessionListItem[]> {
    const scoped = await this.scopedQuery(query, user);
    // 主管名下没有业务员：直接返回空列表，避免 IN () 触发 SQL 异常。
    if (scoped === null) return [];

    const qb = this.applyListFilters(this.sessions.createQueryBuilder('s'), scoped);
    const rows = await qb
      .orderBy('s.dial_at', 'DESC')
      .take(Math.min(scoped.limit ?? 200, 200))
      .getMany();
    const ids = [...new Set(rows.map((row) => Number(row.salesId)).filter((id) => id > 0))];
    const users = ids.length > 0
      ? await this.users.find({ where: { id: In(ids) }, select: { id: true, name: true } })
      : [];
    const names = new Map(users.map((user) => [String(user.id), user.name]));
    // CH-75：单批查询客户姓名/行业/归属业务员，供 APP 通话记录卡片展示。
    const customerIds = [
      ...new Set(rows.map((row) => row.customerId).filter((id): id is number => id !== null && id !== undefined)),
    ];
    const customers = customerIds.length > 0
      ? await this.customers.find({
          where: { id: In(customerIds) },
          select: { id: true, name: true, industry: true, ownerId: true, phoneEnc: true },
        })
      : [];
    const customerMap = new Map(customers.map((c) => [Number(c.id), c]));
    const ownerIds = [
      ...new Set(customers.map((c) => c.ownerId).filter((id): id is number => id !== null && id !== undefined)),
    ];
    const ownerUsers = ownerIds.length > 0
      ? await this.users.find({ where: { id: In(ownerIds) }, select: { id: true, name: true } })
      : [];
    const ownerNames = new Map(ownerUsers.map((u) => [Number(u.id), u.name]));
    return rows.map((row) => {
      const customer = row.customerId === null ? undefined : customerMap.get(Number(row.customerId));
      return toCallSessionListItem(row, names.get(String(row.salesId)) ?? null, {
        customerName: customer?.name ?? null,
        customerIndustry: customer?.industry ?? null,
        customerOwnerName:
          customer?.ownerId === null || customer?.ownerId === undefined
            ? null
            : ownerNames.get(Number(customer.ownerId)) ?? null,
        // CH-75：优先本次实际拨打号码；老记录/离线队列未落 dialed_phone_enc 时，
        // 回退解密客户主手机号，保证卡片顶部始终有明文电话号码。
        dialedPhonePlain:
          row.dialedPhoneEnc !== null && row.dialedPhoneEnc !== undefined
            ? this.aes.decrypt(row.dialedPhoneEnc.toString('utf8'))
            : customer?.phoneEnc !== null && customer?.phoneEnc !== undefined
              ? this.aes.decrypt(customer.phoneEnc.toString('utf8')).split(';')[0] ?? null
              : null,
      });
    });
  }

  /** CH-54：与列表同源 scope + 时间范围 / 业务员筛选，统计总/有效/无效通话数。 */
  public async stats(query: CallListQuery, user: AuthenticatedUser): Promise<CallStats> {
    const scoped = await this.scopedQuery(query, user);
    if (scoped === null) return { total: 0, valid: 0, invalid: 0 };
    const row = await this.applyListFilters(this.sessions.createQueryBuilder('s'), scoped)
      .select('COUNT(*)', 'total')
      .addSelect('COALESCE(SUM(CASE WHEN s.is_valid = 1 THEN 1 ELSE 0 END), 0)', 'valid')
      .addSelect('COALESCE(SUM(CASE WHEN s.is_valid = 0 THEN 1 ELSE 0 END), 0)', 'invalid')
      .getRawOne<{ total: string | number; valid: string | number; invalid: string | number }>();
    return {
      total: Number(row?.total ?? 0),
      valid: Number(row?.valid ?? 0),
      invalid: Number(row?.invalid ?? 0),
    };
  }

  private applyListFilters(
    qb: SelectQueryBuilder<CallSessionEntity>,
    scoped: CallListQuery,
  ): SelectQueryBuilder<CallSessionEntity> {
    if (scoped.salesIds !== undefined && scoped.salesIds.length > 0) {
      qb.andWhere('s.sales_id IN (:...salesIds)', { salesIds: scoped.salesIds });
    } else if (scoped.salesId !== undefined) {
      qb.andWhere('s.sales_id = :salesId', { salesId: scoped.salesId });
    }
    if (scoped.customerId !== undefined) {
      qb.andWhere('s.customer_id = :customerId', { customerId: scoped.customerId });
    }
    if (scoped.belongMonth !== undefined) {
      qb.andWhere('s.belong_month = :belongMonth', { belongMonth: scoped.belongMonth });
    }
    if (scoped.isValid !== undefined) {
      qb.andWhere('s.is_valid = :isValid', { isValid: scoped.isValid });
    }
    if (scoped.fromMs !== undefined && Number.isFinite(scoped.fromMs)) {
      qb.andWhere('s.call_date_ms >= :fromMs', { fromMs: scoped.fromMs });
    }
    if (scoped.toMs !== undefined && Number.isFinite(scoped.toMs)) {
      qb.andWhere('s.call_date_ms <= :toMs', { toMs: scoped.toMs });
    }
    return qb;
  }

  /** 详情：SALES 仅本人；SUPERVISOR 仅所辖；ADMIN 全量。 */
  public async detail(id: number, user: AuthenticatedUser): Promise<CallSessionEntity> {
    const row = await this.sessions.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    await this.assertRowScope(row, user);
    return row;
  }

  /** V2.3：通话备注；SALES 只能改本人，主管/管理员按所辖范围可改。 */
  public async updateNote(id: number, note: string, user: AuthenticatedUser): Promise<void> {
    const row = await this.sessions.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    await this.assertRowScope(row, user);
    const text = note.trim().slice(0, 500);
    await this.sessions.update(id, {
      note: text === '' ? null : text,
      noteUpdatedAt: new Date(),
      noteUpdatedBy: user.id,
    });
  }

  /** V2.3：续拨目标；老记录未留存号码时返回 NOT_FOUND，前端提示「历史通话无可用号码」。 */
  public async redialPhone(
    id: number,
    user: AuthenticatedUser,
  ): Promise<{ readonly customerId: number; readonly phone: string }> {
    const row = await this.sessions.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    await this.assertRowScope(row, user);
    if (row.dialedPhoneEnc === null || row.customerId === null) {
      throw new BizException(ERROR_CODE.NOT_FOUND);
    }
    return {
      customerId: row.customerId,
      phone: this.aes.decrypt(row.dialedPhoneEnc.toString('utf8')),
    };
  }

  /** CH-56：上传通话录音（原始音频二进制），按通话数据范围校验。 */
  public async saveRecording(
    id: number,
    user: AuthenticatedUser,
    audio: Buffer,
    mime: string,
    durationSec: number,
  ): Promise<{ readonly uploaded: boolean; readonly size: number }> {
    const row = await this.detail(id, user);
    if (audio.length === 0 || audio.length > CallReportService.MAX_RECORDING_BYTES) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    const safeMime = mime.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!safeMime.startsWith('audio/') || safeMime.length > 64) {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    if (this.recordings !== undefined) {
      await this.recordings.save(
        this.recordings.create({
          callSessionId: id,
          mime: safeMime,
          fileSize: audio.length,
          durationSec: Math.max(0, Math.min(durationSec, 86_400)),
          audioBlob: audio,
          uploadedBy: user.id,
        }),
      );
      await this.sessions.update(id, { hasRecording: 1 });
    }
    return { uploaded: true, size: audio.length };
  }

  /** CH-56：读取通话录音（带范围校验），供沟通记录在线播放。 */
  public async recordingOf(
    id: number,
    user: AuthenticatedUser,
  ): Promise<{ readonly mime: string; readonly buffer: Buffer; readonly size: number }> {
    const row = await this.detail(id, user);
    if (row.hasRecording !== 1) throw new BizException(ERROR_CODE.NOT_FOUND);
    const rec = await this.recordings?.findOne({ where: { callSessionId: id } });
    if (rec == null) throw new BizException(ERROR_CODE.NOT_FOUND);
    return { mime: rec.mime, buffer: rec.audioBlob, size: rec.fileSize };
  }

  /** 单条记录范围校验，详情 / 备注 / 续拨共用同一口径。 */
  private async assertRowScope(row: CallSessionEntity, user: AuthenticatedUser): Promise<void> {
    if (user.role === ROLE.SALES && row.salesId !== user.id) {
      throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }
    if (user.role === ROLE.SUPERVISOR) {
      // CH-64：主管可见「本人 + 所辖业务员」通话，与 CH-43 客户数据范围同口径。
      const ids = [user.id, ...(await this.supervisedSalesIds(user.id))];
      if (!ids.includes(row.salesId)) {
        throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
      }
    }
  }

  /** 与 DataScopeInterceptor 的 SUPERVISED 口径一致：sys_user.supervisor_id = 当前主管。 */
  private async supervisedSalesIds(supervisorId: number): Promise<readonly number[]> {
    const rows = await this.users.find({
      where: { supervisorId },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** 前端传的 salesId 只能收窄，不能放大；null 表示确定无数据。 */
  private async scopedQuery(
    query: CallListQuery,
    user: AuthenticatedUser,
  ): Promise<CallListQuery | null> {
    if (user.role === ROLE.ADMIN) return query;
    if (user.role === ROLE.SALES) return { ...query, salesId: user.id };

    if (user.role === ROLE.SUPERVISOR) {
      // CH-64：包含主管本人，否则主管从 APP 拨打的通话不会出现在自己的通话记录页。
      const ids = [user.id, ...(await this.supervisedSalesIds(user.id))];
      if (query.salesId !== undefined) {
        if (!ids.includes(query.salesId)) {
          throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
        }
        return { ...query, salesIds: [query.salesId] };
      }
      return { ...query, salesIds: ids };
    }

    throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
  }
}
