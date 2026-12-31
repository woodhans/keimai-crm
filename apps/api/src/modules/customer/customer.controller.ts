/** 客户入口。DataScope 由全局拦截器注入；前端传的 ownerId 已被删除，绝不参与查询。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import {
  ROLE,
  customerImportSchema,
  type CustomerClaimRequest,
  type CustomerImportRequest,
} from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import type { ScopedRequest } from '../../common/interceptors/data-scope.interceptor';
import { CustomerService } from './customer.service';
import { UpdatePhonesDto, UpdateRemarkDto, UpdateStatusDto, type CustomerListQuery } from './customer.dto';

@Controller('customers')
export class CustomerController {
  constructor(private readonly customers: CustomerService) {}

  @Get()
  public list(@Req() req: ScopedRequest, @Query() query: CustomerListQuery): Promise<unknown> {
    return this.customers.list(req.dataScope!, query, req.user);
  }

  @Get('pool')
  public pool(
    @Query() query: CustomerListQuery,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.pool(query, { id: user.id, role: user.role });
  }

  /** CH-51：全库客户所属行业去重列表（供 PC/APP 下拉筛选）。必须声明在 @Get(':id') 之前。 */
  @Get('industries')
  public industries(): Promise<{ readonly items: readonly string[] }> {
    return this.customers.industries();
  }

  @Get(':id')
  public detail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.detail(id, user.role, user.id);
  }

  @Get(':id/trajectory')
  public trajectory(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.customers.trajectory(id);
  }

  /** V2.2：管理员修改有效手机号 / 更多电话（多号「;」分隔）。 */
  /** CH-73：右键标记客户业务状态（八态）。 */
  @Post(':id/status')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.updateStatus(id, body.status, user.id);
  }

  /** CH-57：编辑客户详情备注（公共池 / 客户资料详情共用）。 */
  @Post(':id/remark')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public updateRemark(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateRemarkDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.updateRemark(id, body.remark, user.id);
  }

  @Post(':id/phones')
  @RequireRoles(ROLE.ADMIN)
  public updatePhones(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdatePhonesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.updatePhones(id, body, user.id);
  }

  @Post('import')
  @RequireRoles(ROLE.ADMIN, ROLE.SUPERVISOR)
  public import(
    @Body() body: CustomerImportRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    // ★ 必须过一遍 shared 的 zod schema：CustomerImportRequest 是 TS interface
    //   （无 class 元数据），全局 ValidationPipe 无法为其填充默认值。
    //   不解析则 row.remark 等可选字段为 undefined → 插入 NOT NULL 列失败（40903）。
    const parsed = customerImportSchema.parse(body);
    return this.customers.import(parsed, user.id);
  }

  @Post(':id/claim')
  public claim(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CustomerClaimRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.claim(id, body, user.id);
  }

  @Post(':id/assign')
  @RequireRoles(ROLE.ADMIN, ROLE.SUPERVISOR)
  public assign(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { assigneeId: number; version: number; reason?: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.assign(
      id,
      { assigneeId: body.assigneeId, version: body.version, reason: body.reason },
      user.id,
    );
  }

  @Post(':id/recycle')
  @RequireRoles(ROLE.ADMIN, ROLE.SUPERVISOR)
  public recycle(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { version: number; reasonCode?: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customers.recycle(
      id,
      { version: body.version, reasonCode: body.reasonCode },
      user.id,
    );
  }
}
