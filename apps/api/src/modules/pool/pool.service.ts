/** 公共池查询增强：owner_id IS NULL + 最近系统标签置顶（回流过的客户优先曝光）。 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { CustomerEntity } from '../customer/customer.entity';
import { CustomerSystemTagEntity } from '../tag/customer-system-tag.entity';

export interface PoolItem {
  readonly id: number;
  readonly name: string;
  readonly phoneMask: string;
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
  public async list(limit = 200): Promise<readonly PoolItem[]> {
    const rows = await this.customers.find({
      where: { ownerId: IsNull() },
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
        phoneMask: row.phoneMask,
        poolStatus: row.poolStatus,
        poolReturnSeq: row.poolReturnSeq,
        latestSystemTagContent: tag?.content ?? null,
        latestSystemTagAt: tag?.createdAt.toISOString() ?? null,
        returned: row.poolStatus === 'RETURNED',
      };
    });
  }
}
