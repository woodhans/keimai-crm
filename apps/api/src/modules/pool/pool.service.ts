/** 公共池查询增强：owner_id IS NULL + 最近系统标签置顶（回流过的客户优先曝光）。 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Like, Repository } from 'typeorm';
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
  readonly phoneMask: string;
  readonly phones: readonly string[];
  readonly registeredAddress: string | null;
  readonly industry: string | null;
  readonly poolStatus: string;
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
  ) {}

  /** 公共池列表；最近系统标签（回流）置顶，同组内按回流序号倒序。 */
  public async list(limit = 200, query: PoolQuery = {}): Promise<readonly PoolItem[]> {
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
      return {
        id: row.id,
        name: row.name,
        company: row.company ?? null,
        phoneMask: row.phoneMask,
        phones: PoolService.splitPhones(row.phoneMask),
        registeredAddress: row.registeredAddress ?? null,
        industry: row.industry ?? null,
        poolStatus: row.poolStatus,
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
