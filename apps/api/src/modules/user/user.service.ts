/**
 * 用户服务。禁用为**同一事务**：status=0 + 客户回池 + 系统标签 + 操作日志，
 * 事务提交后才发 account.disabled 事件（B5 消费），避免事件先于数据可见。
 */

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  type AccountDisabledPayload,
  type Role,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { EventBusService } from '../../common/events/event-bus.service';
import { CustomerEntity } from '../customer/customer.entity';
import { OperationLogEntity } from './operation-log.entity';
import { SysUserEntity } from './user.entity';
import type { DisableUserResult, UpdateUserRequest, UserListItem } from './user.dto';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(OperationLogEntity) private readonly logs: Repository<OperationLogEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventBusService,
  ) {}

  public async list(): Promise<readonly UserListItem[]> {
    const rows = await this.users.find({ order: { id: 'ASC' } });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      account: row.account,
      role: row.role,
      status: row.status,
      supervisorId: row.supervisorId ?? null,
    }));
  }

  public async update(id: number, patch: UpdateUserRequest): Promise<UserListItem> {
    const user = await this.users.findOne({ where: { id } });
    if (user === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.supervisorId !== undefined) user.supervisorId = patch.supervisorId;
    if (patch.status !== undefined) user.status = patch.status;
    await this.users.save(user);
    return {
      id: user.id,
      name: user.name,
      account: user.account,
      role: user.role,
      status: user.status,
      supervisorId: user.supervisorId ?? null,
    };
  }

  /** 停用 + 回池 + 系统标签 + 日志，同一事务；提交成功后发 account.disabled。 */
  public async disable(id: number, operatorId: number): Promise<DisableUserResult> {
    const disabledAt = new Date().toISOString();
    const eventId = randomUUID();
    const customerIds = await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(SysUserEntity, { where: { id } });
      if (user === null) throw new BizException(ERROR_CODE.NOT_FOUND);
      user.status = 0;
      await manager.save(user);

      const owned = await manager.find(CustomerEntity, {
        where: { ownerId: id },
        select: { id: true },
      });
      const ids = owned.map((row) => row.id);
      if (ids.length > 0) {
        await manager
          .createQueryBuilder()
          .update(CustomerEntity)
          .set({
            ownerId: null,
            poolStatus: 'RETURNED',
            neverAssignedFlag: 0,
            lastReturnedAt: () => 'NOW(3)',
            lastReturnReasonCode: 'ACCOUNT_DISABLED',
          })
          .where('owner_id = :id', { id })
          .execute();
        // 系统标签（customer_system_tag 由 B2 建服务；本批只写留痕，不改结构）
        await manager.save(
          OperationLogEntity,
          ids.map((cid) => {
            const log = new OperationLogEntity();
            log.userId = operatorId;
            log.action = 'SYSTEM_TAG_ACCOUNT_DISABLED';
            log.target = 'customer';
            log.bizType = 'RETURN';
            log.bizId = cid;
            log.detail = { customerId: cid, disabledUserId: id };
            return log;
          }),
        );
      }

      const log = new OperationLogEntity();
      log.userId = operatorId;
      log.action = 'USER_DISABLED';
      log.target = 'sys_user';
      log.bizType = 'USER';
      log.bizId = id;
      log.detail = { userId: id, customerIds: ids.length };
      await manager.save(log);
      return ids;
    });

    const payload: AccountDisabledPayload = {
      userId: id,
      disabledAt,
      customerIds,
      templateIds: [],
      operatorId,
    };
    await this.events.publish(
      EVENT_NAME.ACCOUNT_DISABLED,
      { type: 'USER', id: operatorId },
      payload,
      eventId,
      disabledAt,
    );
    return { userId: id, customerIds, disabledAt, eventId };
  }

  /** 便于单测：构造最小用户对象，不依赖数据库。 */
  public static roleOf(user: SysUserEntity | null): Role {
    return user?.role ?? ROLE.SALES;
  }
}
