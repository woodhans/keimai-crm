/** 绩效 REST：rules / immediate-recalc / my / results / confirm|pay|new-version。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { ERROR_CODE, ROLE, SETTLE_STATUS, type SettleStatus } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { RuleService } from './rule.service';
import { PerformanceService } from './performance.service';
import { parsePutRule, type ResultListQuery } from './performance.dto';
import { RECALC_TRIGGER } from '@keimai/shared';
import { parsePageParam, withPagination } from '../../common/pagination';

@Controller('performance')
export class PerformanceController {
  constructor(
    private readonly rules: RuleService,
    private readonly performance: PerformanceService,
  ) {}

  @Get('rules')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public rulesList(@Query('month') month?: string): Promise<unknown> {
    return this.rules.list(month);
  }

  @Put('rules')
  @RequireRoles(ROLE.ADMIN)
  public putRule(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser): Promise<unknown> {
    return this.rules.upsert(parsePutRule(body), user);
  }

  @Post('rules/immediate-recalc')
  @RequireRoles(ROLE.ADMIN)
  public async immediateRecalc(
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const raw = (body ?? {}) as Record<string, unknown>;
    if (typeof raw.month !== 'string' || typeof raw.salesId !== 'number') {
      throw new BizException(ERROR_CODE.VALIDATION_FAILED);
    }
    return this.performance.recalc({
      month: raw.month,
      salesId: raw.salesId,
      reason: typeof raw.reason === 'string' ? raw.reason : 'immediate recalc',
      trigger: RECALC_TRIGGER.RULE_IMMEDIATE,
      operator: user,
    });
  }

  /** 本人当月结算。 */
  @Get('my')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public async my(
    @Query('month') month: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const rows = await this.performance.list({
      month,
      salesId: user.id,
      limit: 10,
    });
    return rows[0] ?? null;
  }

  @Get('results')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public results(
    @Query('month') month: string | undefined,
    @Query('salesId') salesId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('page') pageRaw: string | undefined,
    @Query('pageSize') pageSizeRaw: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    if (user.role === ROLE.SALES && salesId !== undefined && Number(salesId) !== user.id) {
      throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }
    const query: ResultListQuery = {
      month,
      salesId:
        user.role === ROLE.SALES ? user.id : salesId === undefined ? undefined : Number(salesId),
      status: status === undefined ? undefined : (status as SettleStatus),
      limit: limit === undefined ? undefined : Number(limit),
    };
    return withPagination(this.performance.list(query), {
      page: parsePageParam(pageRaw),
      pageSize: parsePageParam(pageSizeRaw),
    });
  }

  @Post('results/:id/confirm')
  @RequireRoles(ROLE.ADMIN)
  public confirm(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.performance.transition(id, SETTLE_STATUS.CONFIRMED, user);
  }

  @Post('results/:id/pay')
  @RequireRoles(ROLE.ADMIN)
  public pay(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const voucherNo = (body as { voucherNo?: unknown } | null)?.voucherNo;
    return this.performance.transition(
      id,
      SETTLE_STATUS.PAID,
      user,
      typeof voucherNo === 'string' ? voucherNo : undefined,
    );
  }

  @Post('results/:id/new-version')
  @RequireRoles(ROLE.ADMIN)
  public newVersion(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const reason = (body as { reason?: unknown } | null)?.reason;
    return this.performance.newVersion(
      id,
      typeof reason === 'string' ? reason : 'new version',
      user,
    );
  }
}
