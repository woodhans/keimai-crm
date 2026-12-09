/**
 * 跟进服务：uk_call(call_session_id) 天然幂等（重复 → 40916）；
 * 小结 ≥10 字、意向必填、业务标签 1~5；未补录**不改 is_valid/绩效**，只拦截本人下次拨打。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ERROR_CODE,
  FOLLOW_UP_BIZ_TAG_MAX_COUNT,
  FOLLOW_UP_BIZ_TAG_MIN_COUNT,
  FOLLOW_UP_SUMMARY_MIN_LENGTH,
  INTENTION,
  ALL_EVENT_NAMES,
  EVENT_NAME,
  type Intention,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { EventBusService } from '../../common/events/event-bus.service';
import { FollowUpEntity } from './follow-up.entity';
import { TagService } from '../tag/tag.service';

export interface CreateFollowUpInput {
  readonly customerId: number;
  readonly callSessionId: number;
  readonly summary: string;
  readonly intention: Intention;
  readonly nextFollowAt?: Date | null;
  readonly tags: ReadonlyArray<{ tagId: number; value?: string | null }>;
  readonly isSupplemented?: boolean;
}

/** 独立校验纯函数，便于单测与控制器前置校验。 */
export function validateFollowUp(input: CreateFollowUpInput): void {
  if (input.summary.trim().length < FOLLOW_UP_SUMMARY_MIN_LENGTH) {
    throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
  }
  if (!Object.values(INTENTION).includes(input.intention)) {
    throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
  }
  if (
    input.tags.length < FOLLOW_UP_BIZ_TAG_MIN_COUNT ||
    input.tags.length > FOLLOW_UP_BIZ_TAG_MAX_COUNT
  ) {
    throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
  }
  if (
    input.nextFollowAt !== undefined &&
    input.nextFollowAt !== null &&
    input.nextFollowAt.getTime() < Date.now()
  ) {
    throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
  }
  if (!ALL_EVENT_NAMES.includes(EVENT_NAME.FOLLOW_UP_CREATED)) {
    throw new Error('follow_up.created missing from shared event catalog');
  }
}

@Injectable()
export class FollowUpService {
  constructor(
    @InjectRepository(FollowUpEntity) private readonly followUps: Repository<FollowUpEntity>,
    private readonly tags: TagService,
    private readonly events: EventBusService,
  ) {}

  /** 一通有效通话仅一条跟进：uk_call 命中即 40916，绝不覆盖既有记录。 */
  public async create(input: CreateFollowUpInput, operatorId: number): Promise<FollowUpEntity> {
    validateFollowUp(input);
    const existing = await this.followUps.findOne({
      where: { callSessionId: input.callSessionId },
    });
    if (existing !== null) throw new BizException(ERROR_CODE.FOLLOW_UP_ALREADY_EXISTS);

    const entity = this.followUps.create({
      customerId: input.customerId,
      callSessionId: input.callSessionId,
      salesId: operatorId,
      summary: input.summary,
      intention: input.intention,
      nextFollowAt: input.nextFollowAt ?? null,
      bizTagCount: input.tags.length,
      isSupplemented: input.isSupplemented === true ? 1 : 0,
      supplementedAt: input.isSupplemented === true ? new Date() : null,
      createdBy: operatorId,
      updatedBy: null,
    });
    const saved = await this.followUps.save(entity);
    await this.tags.attachBizTags(input.customerId, input.tags, operatorId, saved.id);

    await this.events.publish(
      EVENT_NAME.FOLLOW_UP_CREATED,
      { type: 'USER', id: operatorId },
      {
        followUpId: saved.id,
        customerId: saved.customerId,
        callSessionId: saved.callSessionId,
        intention: saved.intention,
        bizTagCount: saved.bizTagCount,
      },
      `follow-up:${saved.id}`,
      saved.createdAt.toISOString(),
    );
    return saved;
  }

  /** 24h 补录窗口内更新；不改 is_valid / 绩效状态。 */
  public async update(
    id: number,
    patch: { summary?: string; intention?: Intention; nextFollowAt?: Date | null },
    operatorId: number,
  ): Promise<FollowUpEntity> {
    const row = await this.followUps.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    if (patch.summary !== undefined) {
      if (patch.summary.trim().length < FOLLOW_UP_SUMMARY_MIN_LENGTH) {
        throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
      }
      row.summary = patch.summary;
    }
    if (patch.intention !== undefined) {
      if (!Object.values(INTENTION).includes(patch.intention)) {
        throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
      }
      row.intention = patch.intention;
    }
    if (patch.nextFollowAt !== undefined) row.nextFollowAt = patch.nextFollowAt;
    row.updatedBy = operatorId;
    return this.followUps.save(row);
  }

  /** 列表：可按客户或业务员过滤。 */
  public async list(filter: {
    customerId?: number;
    salesId?: number;
  }): Promise<readonly FollowUpEntity[]> {
    const where: Record<string, number> = {};
    if (filter.customerId !== undefined) where.customerId = filter.customerId;
    if (filter.salesId !== undefined) where.salesId = filter.salesId;
    return this.followUps.find({ where, order: { createdAt: 'DESC' }, take: 200 });
  }

  /**
   * 未补录拦截本人下一次拨打：同一客户存在 24h 内 `isSupplemented=0` 的跟进时拒绝。
   * 本方法**只读** follow_up —— 绝不改 call_session.is_valid 或任何绩效状态。
   */
  public async assertCanDial(customerId: number, salesId: number): Promise<void> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const pending = await this.followUps
      .createQueryBuilder('f')
      .where('f.customer_id = :customerId', { customerId })
      .andWhere('f.sales_id = :salesId', { salesId })
      .andWhere('f.is_supplemented = 0')
      .andWhere('f.created_at >= :since', { since })
      .getCount();
    if (pending > 0) throw new BizException(ERROR_CODE.FOLLOW_UP_VALIDATION_FAILED);
  }
}
