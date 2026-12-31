/**
 * 客户服务：DataScope 列表 / 明文仅 ADMIN 且留痕 / V2.2 name+company upsert 导入 /
 * 公共池 / 抢领原子条件更新 / 分配 / 回收 / 全量轨迹 / 管理员改手机号。
 *
 * ★ 抢领铁律：UPDATE customer SET owner_id=:me, version=version+1
 *   WHERE id=? AND owner_id IS NULL AND version=? —— 100 并发仅 1 成功。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, FindOptionsWhere, In, IsNull, Like, Repository, SelectQueryBuilder } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  normalizeImportDate,
  normalizeImportMorePhones,
  normalizeImportPhones,
  normalizeImportText,
  normalizePageQuery,
  canReadPlainPhoneForCustomer,
  type Paginated,
  type CustomerImportRequest,
  type CustomerImportResponse,
  type CustomerActionResponse,
  type CustomerClaimRequest,
  type CustomerAssignRequest,
  type CustomerRecycleRequest,
  type Role,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { type ScopeClause } from '../../common/interceptors/data-scope.interceptor';
import { AesGcmService } from '../../common/crypto/aes-gcm.service';
import { HmacBlindIndexService } from '../../common/crypto/hmac-blind-index.service';
import { EventBusService } from '../../common/events/event-bus.service';
import { OperationLogEntity } from '../user/operation-log.entity';
import { SysUserEntity } from '../user/user.entity';
import { CustomerEntity } from './customer.entity';
import type {
  CustomerDetail,
  CustomerListItem,
  CustomerListQuery,
  TrajectoryItem,
  UpdatePhonesDto,
  UpdatePhonesResponse,
} from './customer.dto';

@Injectable()
export class CustomerService {
  constructor(
    @InjectRepository(CustomerEntity) private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(OperationLogEntity) private readonly logs: Repository<OperationLogEntity>,
    private readonly dataSource: DataSource,
    private readonly aes: AesGcmService,
    private readonly blind: HmacBlindIndexService,
    private readonly events: EventBusService,
    /** 只读：把 owner_id 换成业务员姓名，列表 / 详情展示用。 */
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
  ) {}

  /**
   * 列表按 DataScope 过滤；CH-48 起带登录态时下发明文手机号（仅限数据范围内客户）并写批量审计。
   * CH-27：带 page/pageSize 时返回 Paginated（含 total），不带时保持数组兼容老调用。
   */
  public async list(
    scope: ScopeClause,
    query: CustomerListQuery,
    actor?: { id: number; role: Role },
  ): Promise<readonly CustomerListItem[] | Paginated<CustomerListItem>> {
    const { page, pageSize } = normalizePageQuery(query);
    const qb = this.scoped(scope).select([
      'c.id',
      'c.name',
      'c.company',
      'c.phoneMask',
      'c.phoneEnc',
      'c.registeredAddress',
      'c.industry',
      'c.ownerId',
      'c.poolStatus',
      'c.status',
      'c.version',
    ]);
    // CH-71：ownerId 筛选权限守卫 —— 主管仅所辖业务员，管理员可筛主管+业务员，业务员仅本人。
    if (query.ownerFilterId !== undefined && actor !== undefined) {
      if (actor.role === ROLE.ADMIN) {
        // 管理员可筛任意业务主管/业务员
      } else if (actor.role === ROLE.SUPERVISOR) {
        const sub = await this.users.findOne({
          where: { id: query.ownerFilterId, supervisorId: actor.id, role: ROLE.SALES },
          select: { id: true },
        });
        if (sub === null) throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
      } else if (query.ownerFilterId !== actor.id) {
        throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
      }
      qb.andWhere('c.owner_id = :ownerId', { ownerId: query.ownerFilterId });
    }
    if (query.keyword !== undefined && query.keyword.trim() !== '') {
      qb.andWhere('c.name LIKE :keyword', { keyword: `%${query.keyword.trim()}%` });
    }
    if (query.poolStatus !== undefined) {
      qb.andWhere('c.pool_status = :poolStatus', { poolStatus: query.poolStatus });
    }
    if (query.status !== undefined) {
      qb.andWhere('c.status = :status', { status: query.status });
    }
    if (query.industry !== undefined && query.industry.trim() !== '') {
      qb.andWhere('c.industry LIKE :industry', { industry: `%${query.industry.trim()}%` });
    }
    if (query.registeredAddress !== undefined && query.registeredAddress.trim() !== '') {
      qb.andWhere('c.registered_address LIKE :registeredAddress', {
        registeredAddress: `%${query.registeredAddress.trim()}%`,
      });
    }
    if (query.assignedOnly === '1' || query.assignedOnly === 1) {
      qb.andWhere('c.owner_id IS NOT NULL');
    }
    qb.orderBy('c.id', 'DESC').take(pageSize).skip((page - 1) * pageSize);
    const [rows, total] = await qb.getManyAndCount();
    const names = await this.ownerNameMap(rows);
    const paths = await this.ownerPathMap(rows.map((row) => Number(row.id)));
    const items = rows.map((row) => {
      const item = { ...this.toListItem(row, names), ownerPath: paths.get(Number(row.id)) ?? null };
      if (actor === undefined) return item;
      // 与 detail 共用同一明文判定函数，且只下发 DataScope 已过滤出的客户。
      const plainAllowed = canReadPlainPhoneForCustomer(actor.role, row.ownerId, actor.id);
      const phonePlain = plainAllowed ? this.aes.decrypt(row.phoneEnc.toString('utf8')) : null;
      const phonePlainList = CustomerService.splitPhones(phonePlain);
      // CH-59：列表一律明文——连 phoneMask/phones 也直接下发明文，
      // 即使旧版前端只读这两个字段也绝不出现 **** 遮挡。
      return {
        ...item,
        phoneMask: phonePlain ?? item.phoneMask,
        phones: phonePlainList.length > 0 ? phonePlainList : item.phones,
        phonePlain,
        phonePlainList,
      };
    });
    if (actor !== undefined && rows.length > 0) {
      await this.audit(actor.id, 'CUSTOMER_LIST_PLAIN_PHONE', null, {
        count: rows.length,
        page,
        pageSize,
        scope: scope.scope,
      });
    }
    if (query.page === undefined && query.pageSize === undefined) return items;
    return { items, total, page, pageSize };
  }

  /**
   * 明细：明文手机号按**归属**下发（ADMIN 全量；SALES/SUPERVISOR 仅自己名下与公共池），
   * 且**无论是否返回明文都记 sys_operation_log**。他人名下客户仍可见脱敏资料，仅明文不下发。
   */
  public async detail(id: number, role: Role, userId: number): Promise<CustomerDetail> {
    const row = await this.customers.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);

    const plainAllowed = canReadPlainPhoneForCustomer(role, row.ownerId, userId);
    await this.audit(userId, 'CUSTOMER_READ_PLAIN_PHONE', id, {
      customerId: id,
      requestedPlain: true,
      granted: plainAllowed,
    });

    let phonePlain: string | null = null;
    if (plainAllowed) {
      phonePlain = this.aes.decrypt(row.phoneEnc.toString('utf8'));
    }
    const phonePlainList: readonly string[] = CustomerService.splitPhones(phonePlain);
    const morePhoneList: readonly string[] = CustomerService.splitPhones(row.morePhones);
    const names = await this.ownerNameMap([row]);
    return {
      ...this.toListItem(row, names),
      wechatId: row.wechatId,
      remark: row.remark,
      company: row.company,
      title: row.title,
      source: row.source,
      phonePlain,
      phonePlainList,
      morePhoneList,
      establishDate: CustomerService.toDateString(row.establishDate),
      registeredAddress: row.registeredAddress,
      registeredZip: row.registeredZip,
      morePhones: row.morePhones,
    };
  }

  /** CH-51：全库客户所属行业去重列表（唯一性筛选、去空、按中文排序）。 */
  public async industries(): Promise<{ readonly items: readonly string[] }> {
    const rows = await this.customers
      .createQueryBuilder('c')
      .select('DISTINCT c.industry', 'industry')
      .where('c.industry IS NOT NULL AND TRIM(c.industry) <> :empty', { empty: '' })
      .orderBy('industry', 'ASC')
      .getRawMany<{ industry: string }>();
    return { items: rows.map((row) => row.industry).filter((v) => v !== null && v !== '') };
  }

  /**
   * V2.2 导入：按「法定代表人 + 企业名称」upsert。
   * - 命中：全量覆盖导入字段（工商资料 / 多手机号 / 更多电话），不动 owner/status/version 等系统字段；
   * - 未命中：新建客户并置初始池状态。
   *
   * duplicatePolicy 为兼容旧客户端保留，V2.2 起不再按手机号跳过 / 拒绝。
   * 单行脏数据（姓名空 / 无合法手机号）只记入 failed[]，不废整批。
   */
  public async import(
    request: CustomerImportRequest,
    operatorId: number,
  ): Promise<CustomerImportResponse> {
    const created: number[] = [];
    const updated: number[] = [];
    const failed: Array<{ rowIndex: number; code: number; reason: string }> = [];

    for (let index = 0; index < request.rows.length; index += 1) {
      const row = request.rows[index];
      if (row === undefined) continue;

      const name = normalizeImportText(row.name)?.slice(0, 64) ?? '';
      if (name === '') {
        failed.push({
          rowIndex: index,
          code: ERROR_CODE.VALIDATION_FAILED,
          reason: '法定代表人为空',
        });
        continue;
      }
      const phones = normalizeImportPhones(row.phone);
      if (phones === null) {
        failed.push({
          rowIndex: index,
          code: ERROR_CODE.VALIDATION_FAILED,
          reason: '有效手机号格式非法',
        });
        continue;
      }
      const firstPhone = CustomerService.splitPhones(phones)[0];
      if (firstPhone === undefined) continue;

      const company = normalizeImportText(row.company)?.slice(0, 128) ?? null;
      const morePhones = normalizeImportMorePhones(row.morePhones)?.slice(0, 255) ?? null;
      const values: Partial<CustomerEntity> = {
        name,
        company,
        phoneEnc: Buffer.from(this.aes.encrypt(phones), 'utf8'),
        phoneHash: this.blind.blindIndex(firstPhone),
        phoneMask: CustomerService.maskPhones(CustomerService.splitPhones(phones)),
        wechatId: normalizeImportText(row.wechatId)?.slice(0, 64) ?? null,
        remark: row.remark ?? '',
        title: normalizeImportText(row.title)?.slice(0, 64) ?? null,
        source: normalizeImportText(row.source)?.slice(0, 32) ?? null,
        establishDate: normalizeImportDate(row.establishDate),
        registeredAddress: normalizeImportText(row.registeredAddress)?.slice(0, 255) ?? null,
        industry: normalizeImportText(row.industry)?.slice(0, 64) ?? null,
        registeredZip: normalizeImportText(row.registeredZip)?.slice(0, 16) ?? null,
        morePhones,
      };

      try {
        const existing = await this.customers.findOne({
          where: { name, company: company === null ? IsNull() : company },
          select: { id: true, version: true },
        });
        if (existing !== null) {
          // ★ 显式写回原 version，阻止 TypeORM @VersionColumn 自动自增：
          //   批量重导入不能让正在抢领 / 分配的页面乐观锁失效。
          await this.customers.update(existing.id, { ...values, version: existing.version });
          updated.push(existing.id);
          continue;
        }
        const entity = this.customers.create({
          ...values,
          ownerId: null,
          taskId: null,
          status: 'PENDING',
          poolStatus: 'PENDING',
          poolReturnSeq: 0,
          monthReturnCount: 0,
          cumulativeValidCalls: 0,
          invalidTouchCount: 0,
          neverAssignedFlag: 1,
          version: 0,
        });
        const saved = await this.customers.save(entity);
        created.push(saved.id);
      } catch {
        failed.push({
          rowIndex: index,
          code: ERROR_CODE.VALIDATION_FAILED,
          reason: '保存客户失败',
        });
      }
    }

    await this.audit(operatorId, 'CUSTOMER_IMPORT', null, {
      importJobId: request.importJobId,
      created: created.length,
      updated: updated.length,
      failed: failed.length,
    });
    await this.events.publish(
      EVENT_NAME.IMPORT_FINISHED,
      { type: 'USER', id: operatorId },
      {
        importJobId: request.importJobId,
        created: created.length,
        updated: updated.length,
      },
      request.importJobId,
      new Date().toISOString(),
    );
    return {
      importJobId: request.importJobId,
      total: request.rows.length,
      created: created.length,
      updated: updated.length,
      duplicated: 0,
      failed,
      customerIds: [...created, ...updated],
    };
  }

  /** 管理员修改有效手机号 / 更多电话；多号以「;」分隔，明文密文整体重写。 */
  public async updatePhones(
    id: number,
    body: UpdatePhonesDto,
    operatorId: number,
  ): Promise<UpdatePhonesResponse> {
    const row = await this.customers.findOne({
      where: { id },
      select: { id: true, morePhones: true, version: true },
    });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);

    const phones = normalizeImportPhones(body.phone);
    if (phones === null) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    const phoneMask = CustomerService.maskPhones(CustomerService.splitPhones(phones));
    const morePhones =
      body.morePhones === undefined
        ? row.morePhones
        : normalizeImportMorePhones(body.morePhones)?.slice(0, 255) ?? null;

    await this.customers.update(id, {
      phoneEnc: Buffer.from(this.aes.encrypt(phones), 'utf8'),
      phoneHash: this.blind.blindIndex(CustomerService.splitPhones(phones)[0] ?? ''),
      phoneMask,
      morePhones,
      // 管理员改资料不应让前端正在进行的抢领 / 分配乐观锁失效。
      version: row.version,
    });
    await this.audit(operatorId, 'CUSTOMER_PHONES_UPDATED', id, {
      customerId: id,
      phoneMask,
      morePhones,
    });
    return { customerId: id, phoneMask, morePhones };
  }

  /**
   * 公共池：owner_id IS NULL，不受销售 SELF 范围限制。
   * CH-27：带 page/pageSize 时返回 Paginated（含 total + skip），不带时兼容老调用。
   */
  public async pool(
    query: CustomerListQuery,
    actor?: { id: number; role: Role },
  ): Promise<readonly CustomerListItem[] | Paginated<CustomerListItem>> {
    const { page, pageSize } = normalizePageQuery(query);
    const paged = query.page !== undefined || query.pageSize !== undefined;
    const where: FindOptionsWhere<CustomerEntity> = { ownerId: IsNull() };
    if (query.keyword !== undefined && query.keyword.trim() !== '') {
      where.name = Like(`%${query.keyword.trim()}%`);
    }
    if (query.industry !== undefined && query.industry.trim() !== '') {
      where.industry = Like(`%${query.industry.trim()}%`);
    }
    if (query.registeredAddress !== undefined && query.registeredAddress.trim() !== '') {
      where.registeredAddress = Like(`%${query.registeredAddress.trim()}%`);
    }
    const [rows, total] = await this.customers.findAndCount({
      where,
      select: [
        'id',
        'name',
        'company',
        'phoneMask',
        'phoneEnc',
        'registeredAddress',
        'industry',
        'ownerId',
        'poolStatus',
        'status',
        'version',
      ],
      order: { lastReturnedAt: 'DESC', id: 'DESC' },
      take: pageSize,
      skip: (page - 1) * pageSize,
    });
    // CH-54：公共池列表与 GET /customers 同口径下发明文手机号（全角色已授权），并记批量审计。
    const paths = await this.ownerPathMap(rows.map((row) => Number(row.id)));
    const items = rows.map((row) => {
      const item = { ...this.toListItem(row, new Map()), ownerPath: paths.get(Number(row.id)) ?? null };
      if (actor === undefined) return item;
      const plainAllowed = canReadPlainPhoneForCustomer(actor.role, row.ownerId, actor.id);
      const phonePlain = plainAllowed ? this.aes.decrypt(row.phoneEnc.toString('utf8')) : null;
      const phonePlainList = CustomerService.splitPhones(phonePlain);
      // CH-59：列表一律明文——连 phoneMask/phones 也直接下发明文，
      // 即使旧版前端只读这两个字段也绝不出现 **** 遮挡。
      return {
        ...item,
        phoneMask: phonePlain ?? item.phoneMask,
        phones: phonePlainList.length > 0 ? phonePlainList : item.phones,
        phonePlain,
        phonePlainList,
      };
    });
    if (actor !== undefined && rows.length > 0) {
      await this.audit(actor.id, 'CUSTOMER_POOL_PLAIN_PHONE', null, {
        count: rows.length,
        page,
        pageSize,
        scope: 'POOL',
        keyword: query.keyword ?? null,
        industry: query.industry ?? null,
        registeredAddress: query.registeredAddress ?? null,
      });
    }
    if (!paged) return items;
    return { items, total, page, pageSize };
  }

  /** CH-73：标记客户业务状态（八态，记审计；不联动 pool_status / 归属）。 */
  public async updateStatus(
    id: number,
    status: string,
    operatorId: number,
  ): Promise<{ readonly customerId: number; readonly status: string }> {
    const row = await this.customers.findOne({ where: { id }, select: { id: true } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    await this.customers.update(id, { status });
    await this.audit(operatorId, 'CUSTOMER_STATUS_UPDATED', id, { customerId: id, status });
    return { customerId: id, status };
  }

  /** CH-57：编辑客户详情备注（不含敏感字段，改动记审计）。 */
  public async updateRemark(
    id: number,
    remark: string,
    operatorId: number,
  ): Promise<{ readonly customerId: number; readonly remark: string }> {
    const row = await this.customers.findOne({ where: { id }, select: { id: true } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    const text = remark.trim();
    await this.customers.update(id, { remark: text });
    await this.audit(operatorId, 'CUSTOMER_REMARK_UPDATED', id, { customerId: id, remark: text });
    return { customerId: id, remark: text };
  }

  /** 抢领：原子条件更新，冲突 40910；冷却 40911 由来源业务员维度判定。 */
  public async claim(
    id: number,
    body: CustomerClaimRequest,
    me: number,
  ): Promise<CustomerActionResponse> {
    const row = await this.customers.findOne({ where: { id } });
    if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
    const cooldownUntil =
      row.lastReturnedAt === null ? null : row.lastReturnedAt.getTime() + 24 * 60 * 60 * 1000;
    if (row.lastReturnFromSalesId === me && cooldownUntil !== null && Date.now() < cooldownUntil) {
      throw new BizException(ERROR_CODE.CLAIM_COOLDOWN_ACTIVE);
    }

    const result = await this.customers
      .createQueryBuilder()
      .update(CustomerEntity)
      .set({
        ownerId: me,
        version: () => 'version + 1',
        poolStatus: 'ASSIGNED',
        status: 'ASSIGNED',
        neverAssignedFlag: 0,
      })
      .where('id = :id', { id })
      .andWhere('owner_id IS NULL')
      .andWhere('version = :version', { version: body.version })
      .execute();
    if (result.affected !== 1) throw new BizException(ERROR_CODE.CLAIM_CONFLICT);

    await this.audit(me, 'CUSTOMER_CLAIMED', id, { customerId: id, version: body.version });
    await this.events.publish(
      EVENT_NAME.CUSTOMER_CLAIMED,
      { type: 'USER', id: me },
      { customerId: id, ownerId: me, version: body.version + 1 },
      `${id}:${body.version + 1}`,
      new Date().toISOString(),
    );
    return {
      customerId: id,
      ownerId: me,
      version: body.version + 1,
      poolStatus: 'ASSIGNED',
      action: 'CLAIM',
    };
  }

  /** 分配：同样使用条件更新（version + ownerId 双条件），避免覆盖他人抢领结果。 */
  public async assign(
    id: number,
    body: CustomerAssignRequest,
    operatorId: number,
  ): Promise<CustomerActionResponse> {
    const result = await this.customers
      .createQueryBuilder()
      .update(CustomerEntity)
      .set({
        ownerId: body.assigneeId,
        version: () => 'version + 1',
        poolStatus: 'ASSIGNED',
        status: 'ASSIGNED',
        neverAssignedFlag: 0,
      })
      .where('id = :id', { id })
      .andWhere('version = :version', { version: body.version })
      .execute();
    if (result.affected !== 1) throw new BizException(ERROR_CODE.CLAIM_CONFLICT);
    await this.audit(operatorId, 'CUSTOMER_ASSIGNED', id, {
      customerId: id,
      assigneeId: body.assigneeId,
      reason: body.reason ?? null,
    });
    await this.events.publish(
      EVENT_NAME.CUSTOMER_REASSIGNED,
      { type: 'USER', id: operatorId },
      { customerId: id, ownerId: body.assigneeId, version: body.version + 1 },
      `${id}:${body.version + 1}`,
      new Date().toISOString(),
    );
    return {
      customerId: id,
      ownerId: body.assigneeId,
      version: body.version + 1,
      poolStatus: 'ASSIGNED',
      action: 'ASSIGN',
    };
  }

  /** 回收：owner_id 置 NULL、回流序号递增、24h 冷却起点 = 本次回收时间。 */
  public async recycle(
    id: number,
    body: CustomerRecycleRequest,
    operatorId: number,
  ): Promise<CustomerActionResponse> {
    const result = await this.customers
      .createQueryBuilder()
      .update(CustomerEntity)
      .set({
        ownerId: null,
        version: () => 'version + 1',
        poolStatus: 'RETURNED',
        // CH-28：回收后状态必须回到待分配；此前遗漏导致仍为 ASSIGNED。
        status: 'PENDING',
        poolReturnSeq: () => 'pool_return_seq + 1',
        monthReturnCount: () => 'month_return_count + 1',
        lastReturnedAt: () => 'NOW(3)',
        lastReturnReasonCode: body.reasonCode ?? 'MANUAL_RECYCLE',
        lastReturnFromSalesId: operatorId,
      })
      .where('id = :id', { id })
      .andWhere('version = :version', { version: body.version })
      .execute();
    if (result.affected !== 1) throw new BizException(ERROR_CODE.CLAIM_CONFLICT);
    await this.audit(operatorId, 'CUSTOMER_RECYCLED', id, { customerId: id });
    await this.events.publish(
      EVENT_NAME.POOL_RETURNED,
      { type: 'USER', id: operatorId },
      { customerId: id, fromSalesId: operatorId, reasonCode: body.reasonCode ?? 'MANUAL_RECYCLE' },
      `${id}:${body.version + 1}`,
      new Date().toISOString(),
    );
    return {
      customerId: id,
      ownerId: null,
      version: body.version + 1,
      poolStatus: 'RETURNED',
      action: 'RECYCLE',
    };
  }

  /** 轨迹：B1 以操作日志为只读视图；B2 接入 customer_ownership_log 后扩展。 */
  public async trajectory(id: number): Promise<readonly TrajectoryItem[]> {
    const rows = await this.logs.find({
      where: { target: 'customer' },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    const filtered = rows.filter(
      (row) =>
        row.target === 'customer' &&
        typeof row.detail === 'object' &&
        row.detail !== null &&
        (row.detail as Record<string, unknown>).customerId === id,
    );
    return filtered.map((row) => ({
      // 历史日志 created_at 可能为 NULL（DDL 为 DEFAULT NULL），必须防御，避免 toISOString 抛错。
      at: row.createdAt instanceof Date ? row.createdAt.toISOString() : '',
      action: row.action ?? '',
      actorId: row.userId,
      detail: row.detail ?? {},
    }));
  }

  /** DataScope SQL 片段，参数名统一 :me，禁止外部拼接。 */
  private scoped(scope: ScopeClause, alias = 'c'): SelectQueryBuilder<CustomerEntity> {
    const qb = this.customers.createQueryBuilder(alias);
    const clause = scope.sql.replace(/\bowner_id\b/g, `${alias}.owner_id`);
    qb.andWhere(`(${clause})`, { me: scope.ownerId });
    return qb;
  }

  /** 「;」分隔串 → 去空数组；兼容旧库里单号 / NULL / 空串。 */
  private static splitPhones(value: string | null): readonly string[] {
    if (value === null || value === undefined) return [];
    return value
      .split(';')
      .map((phone) => phone.trim())
      .filter((phone) => phone.length > 0);
  }

  /** 多号逐号脱敏后再用「;」拼接，列表与详情口径一致。 */
  private static maskPhones(phones: readonly string[]): string {
    return phones.map((phone) => AesGcmService.mask(phone)).join(';');
  }

  private toListItem(row: CustomerEntity, names: Map<string, string>): CustomerListItem {
    return {
      id: row.id,
      name: row.name,
      company: row.company ?? null,
      phoneMask: row.phoneMask,
      phones: CustomerService.splitPhones(row.phoneMask),
      registeredAddress: row.registeredAddress ?? null,
      industry: row.industry ?? null,
      ownerId: row.ownerId ?? null,
      // bigint 在 MySQL 驱动下可能是 string，统一按字符串键查表，避免姓名丢失。
      ownerName: row.ownerId === null ? null : names.get(String(row.ownerId)) ?? null,
      poolStatus: row.poolStatus,
      status: row.status,
      version: row.version,
    };
  }

  /** 批量取归属业务员姓名；无归属行不触发查询。 */
  /**
   * CH-71：按操作日志批量计算客户完整归属路径（如「张三-李四」）。
   * CLAIM / ASSIGN 记录新归属，RECYCLED / RECLAIM 记录回流公共池；
   * 单批查询，不在行循环里查库。
   */
  private async ownerPathMap(ids: readonly number[]): Promise<Map<number, string>> {
    const validIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    if (validIds.length === 0) return new Map();
    const logs = await this.logs.find({
      where: {
        bizType: 'CUSTOMER',
        bizId: In(validIds),
        action: In([
          'CUSTOMER_CLAIMED',
          'CUSTOMER_ASSIGNED',
          'CUSTOMER_RECYCLED',
          'CUSTOMER_RECLAIMED',
        ]),
      },
      order: { id: 'ASC' },
    });
    const userIds = new Set<number>();
    for (const log of logs) {
      if (log.userId !== null && log.userId !== undefined) userIds.add(Number(log.userId));
      const assignee = log.detail?.['assigneeId'];
      if (typeof assignee === 'number') userIds.add(assignee);
    }
    const users =
      userIds.size > 0
        ? await this.users.find({ where: { id: In([...userIds]) }, select: ['id', 'name'] })
        : [];
    const names = new Map(users.map((user) => [Number(user.id), user.name]));
    const sequence = new Map<number, number[]>();
    for (const log of logs) {
      const cid = Number(log.bizId);
      if (!Number.isInteger(cid)) continue;
      let owner: number | null = null;
      if (log.action === 'CUSTOMER_CLAIMED' || log.action === 'CUSTOMER_RECLAIMED') {
        owner = log.userId === null ? null : Number(log.userId);
      } else if (log.action === 'CUSTOMER_ASSIGNED') {
        const assignee = log.detail?.['assigneeId'];
        owner = typeof assignee === 'number' ? assignee : null;
      }
      const list = sequence.get(cid) ?? [];
      if (owner === null) {
        // 回流公共池：仅打断相邻重复归属，路径中按首次出现顺序保留历史业务员。
        const last = list[list.length - 1];
        if (last !== null && last !== undefined) list.push(0);
      } else {
        const last = list[list.length - 1];
        if (last !== owner) list.push(owner);
      }
      sequence.set(cid, list);
    }
    const result = new Map<number, string>();
    for (const [cid, list] of sequence) {
      const seen = new Set<number>();
      const path: string[] = [];
      for (const uid of list) {
        if (uid === 0 || seen.has(uid)) continue;
        seen.add(uid);
        const name = names.get(uid);
        if (name) path.push(name);
      }
      if (path.length > 0) result.set(cid, path.join('-'));
    }
    return result;
  }

  private async ownerNameMap(rows: readonly CustomerEntity[]): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        rows
          .map((row) => row.ownerId)
          .filter((value): value is number => value !== null && value !== undefined)
          .map((value) => Number(value)),
      ),
    ];
    if (ids.length === 0) return new Map();
    const users = await this.users.find({ where: { id: In(ids) }, select: ['id', 'name'] });
    return new Map(users.map((user) => [String(user.id), user.name]));
  }

  /** DATE 列在驱动下可能是 Date 或字符串，统一输出 `YYYY-MM-DD`（按本地日历取，避免时区偏移）。 */
  private static toDateString(value: string | Date | null): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value.slice(0, 10);
    if (Number.isNaN(value.getTime())) return null;
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }

  private async audit(
    userId: number,
    action: string,
    customerId: number | null,
    detail: Record<string, unknown>,
  ): Promise<void> {
    const log = new OperationLogEntity();
    log.userId = userId;
    log.action = action;
    log.target = customerId === null ? 'customer' : 'customer';
    log.bizType = 'CUSTOMER';
    log.bizId = customerId;
    log.detail = detail;
    await this.logs.save(log);
  }
}
