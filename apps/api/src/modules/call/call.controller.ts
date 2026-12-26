/** 通话 REST：POST /calls/token、POST /calls/report、GET /calls、GET /calls/:id。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { CallTokenService } from './call-token.service';
import { CallReportService } from './call-report.service';
import { parseNoteRequest, parseRedialRequest, parseReport, parseTokenRequest } from './call.dto';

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
    @Query('fromMs') fromMs: string | undefined,
    @Query('toMs') toMs: string | undefined,
    @Query('limit') limit: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.reports.list(this.parseListQuery({
      salesId,
      customerId,
      belongMonth,
      isValid,
      fromMs,
      toMs,
      limit,
    }), user);
  }

  /** CH-54：沟通记录统计（与列表同源筛选与数据范围）。必须声明在 @Get(':id') 之前。 */
  @Get('stats')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public stats(
    @Query('salesId') salesId: string | undefined,
    @Query('fromMs') fromMs: string | undefined,
    @Query('toMs') toMs: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.reports.stats(this.parseListQuery({ salesId, fromMs, toMs }), user);
  }

  private parseListQuery(raw: {
    salesId?: string;
    customerId?: string;
    belongMonth?: string;
    isValid?: string;
    fromMs?: string;
    toMs?: string;
    limit?: string;
  }): {
    salesId?: number;
    customerId?: number;
    belongMonth?: string;
    isValid?: number;
    fromMs?: number;
    toMs?: number;
    limit?: number;
  } {
    const num = (value: string | undefined): number | undefined =>
      value === undefined || value.trim() === '' ? undefined : Number(value);
    return {
      salesId: num(raw.salesId),
      customerId: num(raw.customerId),
      belongMonth: raw.belongMonth,
      isValid: num(raw.isValid),
      fromMs: num(raw.fromMs),
      toMs: num(raw.toMs),
      limit: num(raw.limit),
    };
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

  /** V2.3：通话备注（手动输入 / 常用短语保存后都走这里）。 */
  @Post(':id/note')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public async updateNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    await this.reports.updateNote(id, parseNoteRequest(body).note, user);
    return { updated: true };
  }

  /** V2.3：历史通话续拨，服务端解密留存号码后重新签发一次性令牌。 */
  @Post(':id/redial')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public async redial(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    const target = await this.reports.redialPhone(id, user);
    const meta = parseRedialRequest(body);
    return this.tokens.issue(
      {
        customerId: target.customerId,
        phone: target.phone,
        ...meta,
      },
      user,
    );
  }
}
