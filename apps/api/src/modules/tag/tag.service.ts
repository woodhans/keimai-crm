/** 标签服务：字典 CRUD（逻辑删除）、系统标签只读、业务标签 1~5 带值。 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  BIZ_TAG_STATUS,
  ERROR_CODE,
  FOLLOW_UP_BIZ_TAG_MAX_COUNT,
  FOLLOW_UP_BIZ_TAG_MIN_COUNT,
  VALUE_TYPE,
  type ValueType,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { TagDictionaryEntity } from './tag-dictionary.entity';
import { CustomerSystemTagEntity } from './customer-system-tag.entity';
import { CustomerBizTagEntity } from './customer-biz-tag.entity';

@Injectable()
export class TagService {
  constructor(
    @InjectRepository(TagDictionaryEntity) private readonly dict: Repository<TagDictionaryEntity>,
    @InjectRepository(CustomerSystemTagEntity)
    private readonly systemTags: Repository<CustomerSystemTagEntity>,
    @InjectRepository(CustomerBizTagEntity)
    private readonly bizTags: Repository<CustomerBizTagEntity>,
  ) {}

  /** 字典列表：逻辑删除行不可见。 */
  public async dictionary(): Promise<readonly TagDictionaryEntity[]> {
    return this.dict.find({ where: { isDeleted: 0 }, order: { id: 'ASC' } });
  }

  public async createDictionary(
    input: {
      tagName: string;
      category?: string | null;
      valueType?: ValueType;
      valueRequired?: number;
    },
    operatorId: number,
  ): Promise<TagDictionaryEntity> {
    const entity = this.dict.create({
      tagName: input.tagName,
      category: input.category ?? null,
      valueType: input.valueType ?? VALUE_TYPE.NONE,
      valueRequired: input.valueRequired ?? 0,
      enabled: 1,
      isDeleted: 0,
      useCount: 0,
      createdBy: operatorId,
      deletedBy: null,
      deleteReason: null,
      deletedAt: null,
    });
    return this.dict.save(entity);
  }

  /** 更新字典；带值类型的值必填校验由 DTO 保证。 */
  public async updateDictionary(
    id: number,
    patch: Partial<
      Pick<TagDictionaryEntity, 'tagName' | 'category' | 'valueType' | 'valueRequired' | 'enabled'>
    >,
  ): Promise<TagDictionaryEntity> {
    const row = await this.dict.findOne({ where: { id, isDeleted: 0 } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    Object.assign(row, patch);
    return this.dict.save(row);
  }

  /** 逻辑删除，禁止物理删除。 */
  public async deleteDictionary(id: number, operatorId: number, reason: string): Promise<void> {
    const row = await this.dict.findOne({ where: { id, isDeleted: 0 } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    row.isDeleted = 1;
    row.deletedBy = operatorId;
    row.deleteReason = reason;
    row.deletedAt = new Date();
    await this.dict.save(row);
  }

  /** 系统标签只读视图，按客户倒序。 */
  public async listSystemTags(customerId: number): Promise<readonly CustomerSystemTagEntity[]> {
    return this.systemTags.find({
      where: { customerId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * ★ 系统标签结构级不可写：任何写请求一律 42204。
   * 系统标签只由 pool/return 模块内部在回流事务中生成。
   */
  public async writeSystemTagRejected(): Promise<never> {
    throw new BizException(ERROR_CODE.SYSTEM_TAG_IMMUTABLE);
  }

  /** 客户标签合视图：系统标签只读 + 业务标签 ACTIVE。 */
  public async customerTags(customerId: number): Promise<{
    readonly system: readonly CustomerSystemTagEntity[];
    readonly biz: readonly CustomerBizTagEntity[];
  }> {
    const [system, biz] = await Promise.all([
      this.listSystemTags(customerId),
      this.bizTags.find({
        where: { customerId, status: BIZ_TAG_STATUS.ACTIVE },
        order: { createdAt: 'DESC' },
      }),
    ]);
    return { system, biz };
  }

  /**
   * 打业务标签：1~5 个；带值标签的 value 必填；逻辑新增（uk_instance 靠 status 区分）。
   * 幂等：同 customer+tag+sourceFollowUp+ACTIVE 已存在则跳过。
   */
  public async attachBizTags(
    customerId: number,
    tags: readonly { tagId: number; value?: string | null }[],
    operatorId: number,
    sourceFollowUpId: number | null = null,
  ): Promise<readonly CustomerBizTagEntity[]> {
    if (tags.length < FOLLOW_UP_BIZ_TAG_MIN_COUNT || tags.length > FOLLOW_UP_BIZ_TAG_MAX_COUNT) {
      throw new BizException(ERROR_CODE.BIZ_TAG_INVALID);
    }
    const saved: CustomerBizTagEntity[] = [];
    for (const item of tags) {
      const dict = await this.dict.findOne({ where: { id: item.tagId, isDeleted: 0 } });
      if (dict === null) throw new BizException(ERROR_CODE.BIZ_TAG_INVALID);
      if (dict.valueRequired === 1 && (item.value ?? '').length === 0) {
        throw new BizException(ERROR_CODE.BIZ_TAG_INVALID);
      }
      const duplicate = await this.bizTags.findOne({
        where: {
          customerId,
          tagId: item.tagId,
          sourceFollowUpId: sourceFollowUpId === null ? IsNull() : sourceFollowUpId,
          status: BIZ_TAG_STATUS.ACTIVE,
        },
      });
      if (duplicate !== null) continue;
      const entity = this.bizTags.create({
        customerId,
        tagId: item.tagId,
        tagValue: item.value ?? null,
        sourceFollowUpId,
        sourceCallSessionId: null,
        status: BIZ_TAG_STATUS.ACTIVE,
        createdBy: operatorId,
        removedBy: null,
        removeReason: null,
        removedAt: null,
      });
      saved.push(await this.bizTags.save(entity));
    }
    return saved;
  }

  /** 移除业务标签：逻辑留痕，不改系统标签。 */
  public async removeBizTag(
    customerId: number,
    tagInstanceId: number,
    operatorId: number,
    reason: string,
  ): Promise<void> {
    const row = await this.bizTags.findOne({
      where: { id: tagInstanceId, customerId, status: BIZ_TAG_STATUS.ACTIVE },
    });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    row.status = BIZ_TAG_STATUS.REMOVED;
    row.removedBy = operatorId;
    row.removeReason = reason;
    row.removedAt = new Date();
    await this.bizTags.save(row);
  }
}
