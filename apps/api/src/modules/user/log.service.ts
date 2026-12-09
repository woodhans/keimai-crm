/**
 * 操作日志只读服务。数据范围复用 DataScopeInterceptor 的 dataScopeFor 纯函数：
 *   ADMIN=ALL（可按 userId 过滤）、SUPERVISOR=SUPERVISED（所辖用户）、SALES=SELF（本端点无权限）。
 * SALES 访问一律 40302；SUPERVISOR 显式 userId 只能收窄，不能放大。
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { DATA_SCOPE, ERROR_CODE, ROLE, type Role } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { dataScopeFor } from '../../common/interceptors/data-scope.interceptor';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { OperationLogEntity } from './operation-log.entity';
import { SysUserEntity } from './user.entity';
import type { LogQueryInput } from './log.dto';

@Injectable()
export class LogService {
  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly logs: Repository<OperationLogEntity>,
    @InjectRepository(SysUserEntity)
    private readonly users: Repository<SysUserEntity>,
  ) {}

  /** 严格只读：不写任何表、不修改任何行。 */
  public async list(
    query: LogQueryInput,
    actor: AuthenticatedUser,
  ): Promise<readonly OperationLogEntity[]> {
    const clause = dataScopeFor(actor.role, actor.id);
    if (clause.scope === DATA_SCOPE.SELF) {
      throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }

    if (clause.scope === DATA_SCOPE.SUPERVISED) {
      const me = clause.ownerId;
      if (me === null) throw new BizException(ERROR_CODE.FORBIDDEN);
      if (query.userId !== undefined) {
        const inScope = await this.users.count({
          where: { id: query.userId, supervisorId: me },
        });
        if (inScope === 0) throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
      }
    } else if (actor.role !== ROLE.ADMIN) {
      throw new BizException(ERROR_CODE.FORBIDDEN);
    }

    const qb = this.logs.createQueryBuilder('l');
    if (clause.scope === DATA_SCOPE.SUPERVISED) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM sys_user u WHERE u.id = l.user_id AND u.supervisor_id = :me)',
        { me: clause.ownerId },
      );
    }
    this.applyFilters(qb, query);
    return qb.orderBy('l.created_at', 'DESC').take(query.limit).getMany();
  }

  /** 供控制器前置校验：SALES 不得进入本端点。 */
  public static canRead(role: Role): boolean {
    return role === ROLE.ADMIN || role === ROLE.SUPERVISOR;
  }

  private applyFilters(qb: SelectQueryBuilder<OperationLogEntity>, query: LogQueryInput): void {
    if (query.userId !== undefined) qb.andWhere('l.user_id = :userId', { userId: query.userId });
    if (query.action !== undefined) qb.andWhere('l.action = :action', { action: query.action });
    if (query.target !== undefined) qb.andWhere('l.target = :target', { target: query.target });
    if (query.from !== undefined) {
      qb.andWhere('l.created_at >= :from', { from: `${query.from}T00:00:00.000+08:00` });
    }
    if (query.to !== undefined) {
      qb.andWhere('l.created_at <= :to', { to: `${query.to}T23:59:59.999+08:00` });
    }
  }
}
