/** 通话 REST：POST /calls/token、POST /calls/report、GET /calls、GET /calls/:id。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CallTokenService } from './call-token.service';
import { CallReportService } from './call-report.service';
import { parseReport, parseTokenRequest } from './call.dto';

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
    return this.reports.list(
      {
        salesId: salesId === undefined ? undefined : Number(salesId),
        customerId: customerId === undefined ? undefined : Number(customerId),
        belongMonth,
        isValid: isValid === undefined ? undefined : Number(isValid),
        limit: limit === undefined ? undefined : Number(limit),
      },
      user,
    );
  }

  @Get(':id')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public detail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    // 范围校验下沉到服务层：SALES 仅本人、SUPERVISOR 仅所辖、ADMIN 全量。
    return this.reports.detail(id, user);
  }
}
