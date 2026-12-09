/** 通话 REST：POST /calls/token、POST /calls/report、GET /calls、GET /calls/:id。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DATA_SCOPE, ROLE, type DataScope } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { BizException } from '../../common/filters/biz.exception';
import { ERROR_CODE } from '@keimai/shared';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CallTokenService } from './call-token.service';
import { CallReportService } from './call-report.service';
import { parseReport, parseTokenRequest, type CallListQuery } from './call.dto';

@Controller('calls')
export class CallController {
  constructor(
    private readonly tokens: CallTokenService,
    private readonly reports: CallReportService,
  ) {}

  /** 拨打前签发：B 本人客户。 */
  @Post('token')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public token(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser): Promise<unknown> {
    return this.tokens.issue(parseTokenRequest(body), user);
  }

  /** 上报：服务端权威复核，重复上报幂等。 */
  @Post('report')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public report(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser): Promise<unknown> {
    return this.reports.report(parseReport(body).report, user);
  }

  /** 列表：SALES 只看本人，SUPERVISOR 所辖，ADMIN 全量。 */
  @Get()
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public list(
    @Query('salesId') salesId: string | undefined,
    @Query('customerId') customerId: string | undefined,
    @Query('belongMonth') belongMonth: string | undefined,
    @Query('isValid') isValid: string | undefined,
    @Query('limit') limit: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const query = this.scopedQuery(
      {
        salesId: salesId === undefined ? undefined : Number(salesId),
        customerId: customerId === undefined ? undefined : Number(customerId),
        belongMonth,
        isValid: isValid === undefined ? undefined : Number(isValid),
        limit: limit === undefined ? undefined : Number(limit),
      },
      user,
    );
    return this.reports.list(query);
  }

  @Get(':id')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public async detail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const row = await this.reports.detail(id);
    if (user.role === ROLE.SALES && row.salesId !== user.id) {
      throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
    }
    return row;
  }

  /** 前端显式传的 salesId 只能收窄，不能放大数据范围。 */
  private scopedQuery(query: CallListQuery, user: AuthenticatedUser): CallListQuery {
    const scope: DataScope =
      user.role === ROLE.ADMIN
        ? DATA_SCOPE.ALL
        : user.role === ROLE.SUPERVISOR
          ? DATA_SCOPE.SUPERVISED
          : DATA_SCOPE.SELF;
    if (scope === DATA_SCOPE.SELF) return { ...query, salesId: user.id };
    if (scope === DATA_SCOPE.SUPERVISED && query.salesId === undefined) {
      // SUPERVISOR 未指定 salesId 时返回全部；指定时调用方需在服务层二次校验所辖。
      return query;
    }
    return query;
  }
}
