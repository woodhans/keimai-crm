/**
 * 用户服务。禁用为**同一事务**：status=0 + 客户回池 + 系统标签 + 操作日志，
 * 事务提交后才发 account.disabled 事件（B5 消费），避免事件先于数据可见。
 */

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { DataSource, Repository } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  normalizePageQuery,
  paginateArray,
  type AccountDisabledPayload,
  type Paginated,
  type Role,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { EventBusService } from '../../common/events/event-bus.service';
import { CustomerEntity } from '../customer/customer.entity';
import { OperationLogEntity } from './operation-log.entity';
import { SysUserEntity } from './user.entity';
import type { DisableUserResult, UpdateUserRequest, UserListItem } from './user.dto';
import { isUserVisible } from './user-scope';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(OperationLogEntity) private readonly logs: Repository<OperationLogEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventBusService,
  ) {}

  /** 既有调用（内部/旧版）：返回全量数组，保持向后兼容。 */
  public async list(): Promise<readonly UserListItem[]> {
    const rows = await this.users.find({ order: { id: 'ASC' } });
    return this.toItems(rows);
  }

  /**
   * CH-26：用户管理页分页列表 + 数据范围守卫。
   * - ADMIN：全部非 ADMIN 账号（主管 + 业务员）。
   * - SUPERVISOR：仅 supervisor_id = 自己 的业务员（不含自己、不含其它主管）。
   */
  public async listPaged(
    query: {
      page?: number;
      pageSize?: number;
      role?: Role;
      status?: number;
    },
    actor: { id: number; role: Role },
  ): Promise<Paginated<UserListItem>> {
    const all = await this.users.find({ order: { id: 'ASC' } });
    // ADMIN 视角：排除其它 ADMIN（用户管理页只管主管+业务员）。
    let scoped = all.filter(
      (row) => row.role !== ROLE.ADMIN && isUserVisible(actor, row),
    );
    if (query.role !== undefined) scoped = scoped.filter((row) => row.role === query.role);
    if (query.status !== undefined) scoped = scoped.filter((row) => row.status === query.status);
    return paginateArray(await this.toItems(scoped), {
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  /** CH-26：单个账号详情（带数据范围守卫）。 */
  public async getById(
    id: number,
    actor: { id: number; role: Role },
  ): Promise<UserListItem> {
    const row = await this.users.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    this.assertScoped(row, actor);
    return (await this.toItems([row]))[0]!;
  }

  /** CH-26：新增账号（仅 ADMIN 可调用，controller 层守卫）；密码 argon2id 哈希。 */
  public async create(
    input: {
      name: string;
      account: string;
      password: string;
      role: Role;
      supervisorId?: number;
      phone?: string;
      simPhones?: string;
    },
    operatorId: number,
  ): Promise<UserListItem> {
    if (input.role === ROLE.ADMIN) throw new BizException(ERROR_CODE.FORBIDDEN);
    const dup = await this.users.findOne({ where: { account: input.account } });
    if (dup !== null) throw new BizException(ERROR_CODE.DUPLICATE_ACCOUNT);
    const row = new SysUserEntity();
    row.name = input.name;
    row.account = input.account;
    row.pwdHash = await argon2.hash(input.password);
    row.role = input.role;
    row.status = 1;
    row.supervisorId = input.supervisorId ?? null;
    // CH-29：新增账号可同时落手机号。
    row.phone = input.phone ?? null;
    row.simPhones = input.simPhones?.trim() || null;
    const saved = await this.users.save(row);
    await this.audit(operatorId, 'USER_CREATED', saved.id, {
      userId: saved.id,
      account: saved.account,
      role: saved.role,
    });
    return (await this.toItems([saved]))[0]!;
  }

  /** CH-26：主管下拉（仅 ADMIN）。 */
  public async supervisors(): Promise<readonly { id: number; name: string; account: string }[]> {
    const rows = await this.users.find({
      where: { role: ROLE.SUPERVISOR, status: 1 },
      order: { id: 'ASC' },
    });
    return rows.map((row) => ({ id: row.id, name: row.name, account: row.account }));
  }

  /** CH-26：写操作归属校验——SUPERVISOR 只能操作自己名下的业务员。 */
  private assertScoped(row: SysUserEntity, actor: { id: number; role: Role }): void {
    if (!isUserVisible(actor, row)) throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
  }

  /** CH-26：带归属校验的更新入口（controller 调用）。 */
  public async updateScoped(
    id: number,
    patch: import('./user.dto').UpdateUserRequest,
    actor: { id: number; role: Role },
  ): Promise<UserListItem> {
    const user = await this.users.findOne({ where: { id } });
    if (user === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    this.assertScoped(user, actor);
    // SUPERVISOR 不得改角色/主管，防越权提权。
    if (actor.role !== ROLE.ADMIN) {
      delete (patch as { role?: Role }).role;
      delete (patch as { supervisorId?: number }).supervisorId;
    }
    const updated = await this.update(id, patch);
    await this.audit(actor.id, 'USER_UPDATED', id, { userId: id, fields: Object.keys(patch) });
    return updated;
  }

  /** CH-26：带归属校验的停用入口（controller 调用）。 */
  public async disableScoped(
    id: number,
    actor: { id: number; role: Role },
  ): Promise<DisableUserResult> {
    const user = await this.users.findOne({ where: { id } });
    if (user === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    this.assertScoped(user, actor);
    return this.disable(id, actor.id);
  }

  /** 统一映射（补 supervisorName / createdAt）。 */
  private async toItems(rows: readonly SysUserEntity[]): Promise<readonly UserListItem[]> {
    const supervisorIds = [
      ...new Set(rows.map((r) => r.supervisorId).filter((id): id is number => id !== null)),
    ];
    const supervisorNames = new Map<number, string>();
    if (supervisorIds.length > 0) {
      const sups = await this.users.find({ where: supervisorIds.map((id) => ({ id })) });
      sups.forEach((s) => supervisorNames.set(s.id, s.name));
    }
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      account: row.account,
      phone: row.phone ?? null,
      simPhones: row.simPhones ?? null,
      role: row.role,
      status: row.status,
      supervisorId: row.supervisorId ?? null,
      supervisorName: row.supervisorId === null ? null : supervisorNames.get(row.supervisorId) ?? null,
      // 新建/旧数据可能无 createdAt（CreateDateColumn 由 DB 回填，save 返回对象未必含值）。
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : '',
    }));
  }

  /** 通用审计写入（复用 OperationLogEntity）。 */
  private async audit(
    operatorId: number,
    action: string,
    bizId: number | null,
    detail: Record<string, unknown>,
  ): Promise<void> {
    const log = new OperationLogEntity();
    log.userId = operatorId;
    log.action = action;
    log.target = 'sys_user';
    log.bizType = 'USER';
    log.bizId = bizId;
    log.detail = detail;
    await this.logs.save(log);
  }

  public async update(id: number, patch: UpdateUserRequest): Promise<UserListItem> {
    const user = await this.users.findOne({ where: { id } });
    if (user === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    if (patch.name !== undefined) user.name = patch.name;
    // CH-29：管理员/主管可在用户管理页维护手机号。
    if (patch.phone !== undefined) user.phone = patch.phone;
    if (patch.simPhones !== undefined) user.simPhones = patch.simPhones.trim() || null;
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.supervisorId !== undefined) user.supervisorId = patch.supervisorId;
    if (patch.status !== undefined) user.status = patch.status;
    await this.users.save(user);
    return (await this.toItems([user]))[0]!;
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
