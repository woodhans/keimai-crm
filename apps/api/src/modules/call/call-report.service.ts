/**
 * 通话上报：服务端以 call_token_ledger 为权威快照复核端侧回带值。
 * 快照不一致 → 40914；dedup_key 命中 → 幂等返回既有记录，不二次入账；
 * is_valid / is_counted_performance 在首次入账时一次性固化，后续永不重算。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CALL_DIRECTION,
  CALL_REPORT_GRACE_SEC,
  CALL_TOKEN_STATUS,
  ERROR_CODE,
  ROLE,
  type CallReportRequest,
  type CallReportResponse,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CustomerEntity } from '../customer/customer.entity';
import { belongMonthOf, judgeCall } from './call-judge.domain';
import { CallSessionEntity, CallTokenLedgerEntity } from './call.entity';
import type { CallListQuery } from './call.dto';

/** 快照比对：issuedAt 用 ISO 串逐字比对，任何差异都视为篡改。 */
export function snapshotMatches(report: CallReportRequest, token: CallTokenLedgerEntity): boolean {
  return (
    report.thresholdSnapshotSec === token.thresholdSnapshotSec &&
    report.thresholdLevel === token.thresholdLevel &&
    report.thresholdIssuedAt === token.issuedAt.toISOString()
  );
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
  ) {}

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
    const ownershipValid =
      payload.customerId === null
        ? false
        : (await this.customers.count({
            where: { id: payload.customerId, ownerId: token.salesId },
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
      customerId: payload.customerId,
      salesId: token.salesId,
      phoneHash: payload.phoneHash,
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

  /** 列表：数据范围由调用方按角色注入 salesId。 */
  public async list(query: CallListQuery): Promise<readonly CallSessionEntity[]> {
    const qb = this.sessions.createQueryBuilder('s');
    if (query.salesId !== undefined)
      qb.andWhere('s.sales_id = :salesId', { salesId: query.salesId });
    if (query.customerId !== undefined) {
      qb.andWhere('s.customer_id = :customerId', { customerId: query.customerId });
    }
    if (query.belongMonth !== undefined) {
      qb.andWhere('s.belong_month = :belongMonth', { belongMonth: query.belongMonth });
    }
    if (query.isValid !== undefined)
      qb.andWhere('s.is_valid = :isValid', { isValid: query.isValid });
    return qb
      .orderBy('s.dial_at', 'DESC')
      .take(Math.min(query.limit ?? 200, 200))
      .getMany();
  }

  /** 单条详情：归属范围由控制器/调用方校验。 */
  public async detail(id: number): Promise<CallSessionEntity> {
    const row = await this.sessions.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    return row;
  }
}
