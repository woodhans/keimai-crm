/**
 * 回流服务：把 B1 的内联回流提升为独立状态机 + 四表落库（同一事务）。
 * 单次无效触达即回流；VOICEMAIL_IVR/NETWORK_ERROR 直接 no-op；冷却仅来源业务员。
 */

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  EVENT_NAME,
  POOL_STATUS,
  RETURN_REASON_CODE,
  TRIGGER_TYPE,
  type ReturnReasonCode,
} from '@keimai/shared';
import { EventBusService } from '../../common/events/event-bus.service';
import { CustomerEntity } from '../customer/customer.entity';
import { CustomerSystemTagEntity } from '../tag/customer-system-tag.entity';
import { CustomerInvalidTouchEntity } from './customer-invalid-touch.entity';
import { PoolCooldownEntity } from './pool-cooldown.entity';
import { PoolReturnRecordEntity } from './pool-return-record.entity';
import {
  COOLDOWN_MS,
  belongMonth,
  isInvalidTouch,
  nextReturnSeq,
  shouldReturn,
  systemTagCodeFor,
  systemTagContent,
} from './return.domain';
import type { ApplyReturnInput, ApplyReturnResult, ReturnListQuery } from './return.dto';

@Injectable()
export class ReturnService {
  constructor(
    @InjectRepository(PoolReturnRecordEntity)
    private readonly records: Repository<PoolReturnRecordEntity>,
    @InjectRepository(PoolCooldownEntity)
    private readonly cooldowns: Repository<PoolCooldownEntity>,
    @InjectRepository(CustomerInvalidTouchEntity)
    private readonly touches: Repository<CustomerInvalidTouchEntity>,
    @InjectRepository(CustomerSystemTagEntity)
    private readonly systemTags: Repository<CustomerSystemTagEntity>,
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventBusService,
  ) {}

  /** GET /returns：全量回流留痕，倒序。 */
  public async list(query: ReturnListQuery): Promise<readonly PoolReturnRecordEntity[]> {
    const where: Record<string, unknown> = {};
    if (query.customerId !== undefined) where.customerId = query.customerId;
    if (query.salesId !== undefined) where.returnFromSalesId = query.salesId;
    if (query.belongMonth !== undefined) where.belongMonth = query.belongMonth;
    return this.records.find({ where, order: { returnedAt: 'DESC' }, take: 200 });
  }

  /**
   * 无效触达 → 回流状态机。非回流原因（VOICEMAIL_IVR / NETWORK_ERROR）零写入、零事件。
   */
  public async apply(input: ApplyReturnInput): Promise<ApplyReturnResult> {
    if (!shouldReturn(input.reasonCode)) {
      return {
        returned: false,
        returnId: null,
        poolReturnSeq: 0,
        systemTagId: null,
        cooldownUntil: null,
      };
    }

    const result = await this.dataSource.transaction(async (manager) => {
      // 1) 无效触达留痕（uk_call 幂等：同 callSessionId 重复直接返回既有）
      const dup = await manager.findOne(CustomerInvalidTouchEntity, {
        where: { callSessionId: input.callSessionId },
      });
      if (dup !== null) {
        return {
          returned: false,
          returnId: null,
          poolReturnSeq: 0,
          systemTagId: null,
          cooldownUntil: null,
        };
      }
      const touch = manager.create(CustomerInvalidTouchEntity, {
        customerId: input.customerId,
        salesId: input.salesId,
        callSessionId: input.callSessionId,
        reasonCode: input.reasonCode,
        touchedAt: input.touchedAt,
        isCounted: isInvalidTouch(input.reasonCode) ? 1 : 0,
        mergedIntoId: null,
        seqInCycle: 1,
      });
      await manager.save(touch);

      const customer = await manager.findOne(CustomerEntity, { where: { id: input.customerId } });
      if (customer === null) {
        return {
          returned: false,
          returnId: null,
          poolReturnSeq: 0,
          systemTagId: null,
          cooldownUntil: null,
        };
      }
      const seq = nextReturnSeq(customer.poolReturnSeq ?? 0);
      const month = belongMonth(input.touchedAt);
      const content = systemTagContent(input.reasonCode, input.salesName, input.reasonName);

      // 2) 系统标签（结构级只读，由本状态机唯一生成）
      const tag = manager.create(CustomerSystemTagEntity, {
        customerId: input.customerId,
        tagCode: systemTagCodeFor(input.reasonCode),
        content,
        reasonCode: input.reasonCode,
        sourceType: 'POOL_RETURN',
        sourceId: null,
        sourceCallSessionId: input.callSessionId,
        sourceSalesId: input.salesId,
        followUpStatus: 'PENDING',
        followedAt: null,
      });
      const savedTag = await manager.save(tag);

      // 3) 回流记录（uk_seq 唯一）
      const record = manager.create(PoolReturnRecordEntity, {
        customerId: input.customerId,
        poolReturnSeq: seq,
        returnedAt: input.touchedAt,
        returnReasonCode: input.reasonCode,
        returnReasonName: input.reasonName,
        returnFromSalesId: input.salesId,
        returnFromSalesName: input.salesName,
        triggerType: TRIGGER_TYPE.INSTANT,
        invalidTouchCount: 1,
        systemTagId: savedTag.id,
        systemTagContent: content,
        belongMonth: month,
        monthReturnCount: customer.monthReturnCount + 1,
        isOverLimit: 0, // R-B 废止超限升级，恒 0
        manualTicketId: null, // R-B 工单零写入
        beforeOwnerId: customer.ownerId ?? input.salesId,
      });
      const savedRecord = await manager.save(record);
      // uk_source 用 record.id 回填
      savedTag.sourceId = savedRecord.id;
      await manager.save(savedTag);

      // 4) 24h 冷却：仅来源业务员一行
      const until = new Date(input.touchedAt.getTime() + COOLDOWN_MS);
      const cooldown = manager.create(PoolCooldownEntity, {
        customerId: input.customerId,
        salesId: input.salesId,
        returnId: savedRecord.id,
        cooldownFrom: input.touchedAt,
        cooldownUntil: until,
      });
      await manager.save(cooldown);

      // 5) 客户回池（原子条件更新，version +1）
      await manager
        .createQueryBuilder()
        .update(CustomerEntity)
        .set({
          ownerId: null,
          poolStatus: POOL_STATUS.RETURNED,
          poolReturnSeq: seq,
          monthReturnCount: customer.monthReturnCount + 1,
          lastReturnedAt: input.touchedAt,
          lastReturnReasonCode: input.reasonCode,
          lastReturnFromSalesId: input.salesId,
          invalidTouchCount: () => 'invalid_touch_count + 1',
          lastInvalidTouchAt: input.touchedAt,
          neverAssignedFlag: 0,
          version: () => 'version + 1',
        })
        .where('id = :id', { id: input.customerId })
        .execute();

      return {
        returned: true,
        returnId: savedRecord.id,
        poolReturnSeq: seq,
        systemTagId: savedTag.id,
        cooldownUntil: until.toISOString(),
      };
    });

    if (result.returned) {
      await this.events.publish(
        EVENT_NAME.POOL_RETURNED,
        { type: 'USER', id: input.salesId },
        {
          customerId: input.customerId,
          returnId: result.returnId,
          poolReturnSeq: result.poolReturnSeq,
          reasonCode: input.reasonCode,
          fromSalesId: input.salesId,
        },
        `return:${result.returnId}`,
        input.touchedAt.toISOString(),
      );
    }
    return result;
  }

  /** 排除类原因不回流也不计数（供 B3 通话判定直接调用）。 */
  public isReturnable(code: ReturnReasonCode): boolean {
    return code !== RETURN_REASON_CODE.VOICEMAIL_IVR && code !== RETURN_REASON_CODE.NETWORK_ERROR;
  }
}

/** 便于调用方生成唯一事件 ID。 */
export function newReturnEventId(): string {
  return randomUUID();
}
