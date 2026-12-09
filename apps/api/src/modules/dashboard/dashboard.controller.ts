/** 看板 REST：GET /dashboard/daily、GET /dashboard/daily/snapshots；零轮询。 */

import { Controller, Get, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { DashboardService, type DashboardScope } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('daily')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public daily(
    @Query('date') date: string | undefined,
    @Query('scopeType') scopeType: string | undefined,
    @Query('scopeId') scopeId: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.dashboard.daily(date ?? todayShanghai(), this.scope(scopeType, scopeId, user));
  }

  @Get('daily/snapshots')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public snapshots(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('scopeType') scopeType: string | undefined,
    @Query('scopeId') scopeId: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.dashboard.snapshots(this.scope(scopeType, scopeId, user), from, to);
  }

  /** 前端传的 scope 只能收窄：SALES 强制 SELF。 */
  private scope(
    scopeType: string | undefined,
    scopeId: string | undefined,
    user: AuthenticatedUser,
  ): DashboardScope {
    if (user.role === ROLE.SALES) {
      return { scopeType: 'USER', scopeId: user.id };
    }
    if (scopeType === 'USER' && scopeId !== undefined) {
      return { scopeType: 'USER', scopeId: Number(scopeId) };
    }
    if (user.role === ROLE.SUPERVISOR && scopeType === undefined) {
      return { scopeType: 'DEPT', scopeId: user.id };
    }
    const resolved = scopeType === 'DEPT' ? 'DEPT' : 'GLOBAL';
    return { scopeType: resolved, scopeId: scopeId === undefined ? 0 : Number(scopeId) };
  }
}

/** 上海时区当日 YYYY-MM-DD。 */
export function todayShanghai(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}
