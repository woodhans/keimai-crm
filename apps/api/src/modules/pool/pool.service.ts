/** 公共池查询增强：owner_id IS NULL + 最近系统标签置顶（回流过的客户优先曝光）。 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Like, Repository } from 'typeorm';
import { AesGcmService } from '../../common/crypto/aes-gcm.service';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CustomerEntity } from '../customer/customer.entity';
import { CustomerSystemTagEntity } from '../tag/customer-system-tag.entity';

export interface PoolQuery {
  readonly keyword?: string;
  readonly registeredAddress?: string;
  readonly industry?: string;
}

export interface PoolItem {
  readonly id: number;
  readonly name: string;
  readonly company: string | null;
  /** CH-59：公共池列表所有手机号字段一律明文，无星号遮挡。 */
  readonly phoneMask: string;
  readonly phones: readonly string[];
  readonly phonePlain: string;
  readonly phonePlainList: readonly string[];
  readonly registeredAddress: string | null;
  readonly industry: string | null;
  readonly poolStatus: string;
  /** CH-73：业务状态（八态），供姓名列着色与右键标记。 */
  readonly status: string;
  readonly poolReturnSeq: number;
  readonly latestSystemTagContent: string | null;
  readonly latestSystemTagAt: string | null;
  readonly returned: boolean;
}

@Injectable()
export class PoolService {
  constructor(
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(CustomerSystemTagEntity)
    private readonly tags: Repository<CustomerSystemTagEntity>,
    private readonly aes?: AesGcmService,
  ) {}

  /** 公共池列表；最近系统标签（回流）置顶，同组内按回流序号倒序。 */
  public async list(
    limit = 200,
    query: PoolQuery = {},
    _actor?: AuthenticatedUser,
  ): Promise<readonly PoolItem[]> {
    const where: FindOptionsWhere<CustomerEntity> = { ownerId: IsNull() };
    if (query.keyword !== undefined && query.keyword.trim() !== '') {
      where.name = Like(`%${query.keyword.trim()}%`);
    }
    if (query.registeredAddress !== undefined && query.registeredAddress.trim() !== '') {
      where.registeredAddress = Like(`%${query.registeredAddress.trim()}%`);
    }
    if (query.industry !== undefined && query.industry.trim() !== '') {
      where.industry = Like(`%${query.industry.trim()}%`);
    }
    const rows = await this.customers.find({
      where,
      order: { lastReturnedAt: 'DESC', id: 'DESC' },
      take: Math.min(limit, 500),
    });
    const customerIds = rows.map((row) => row.id);
    const latestTags =
      customerIds.length === 0
        ? []
        : await this.tags
            .createQueryBuilder('t')
            .where('t.customer_id IN (:...ids)', { ids: customerIds })
            .orderBy('t.created_at', 'DESC')
            .getMany();

    const byCustomer = new Map<number, CustomerSystemTagEntity>();
    for (const tag of latestTags) {
      if (!byCustomer.has(tag.customerId)) byCustomer.set(tag.customerId, tag);
    }

    return rows.map((row) => {
      const tag = byCustomer.get(row.id);
      // CH-59：PC 公共池实际走 /pool（本服务），此前只改了 /customers/pool 导致列表仍脱敏。
      // 这里解密后把 phoneMask / phones / phonePlain / phonePlainList 四字段统一置为明文。
      const phonePlain =
        this.aes !== undefined && row.phoneEnc !== null && row.phoneEnc !== undefined
          ? this.aes.decrypt(row.phoneEnc.toString('utf8'))
          : row.phoneMask;
      const phonePlainList = PoolService.splitPhones(phonePlain);
      return {
        id: row.id,
        name: row.name,
        company: row.company ?? null,
        phoneMask: phonePlain,
        phones: phonePlainList,
        phonePlain,
        phonePlainList,
        registeredAddress: row.registeredAddress ?? null,
        industry: row.industry ?? null,
        poolStatus: row.poolStatus,
        status: row.status,
        poolReturnSeq: row.poolReturnSeq,
        latestSystemTagContent: tag?.content ?? null,
        latestSystemTagAt: tag?.createdAt.toISOString() ?? null,
        returned: row.poolStatus === 'RETURNED',
      };
    });
  }

  private static splitPhones(value: string | null): readonly string[] {
    if (value === null || value === undefined) return [];
    return value
      .split(';')
      .map((phone) => phone.trim())
      .filter((phone) => phone.length > 0);
  }
}
