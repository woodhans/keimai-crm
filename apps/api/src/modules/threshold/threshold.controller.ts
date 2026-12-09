/** 阈值 REST：GET /thresholds/effective、PUT /thresholds/global、
 * PUT|DELETE /thresholds/customers/:id、GET /thresholds/change-logs。 */

import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { GLOBAL_THRESHOLD_SCOPE_ID, ThresholdService } from './threshold.service';
import {
  parseCustomerUpsert,
  parsePositiveId,
  parseUpsertThreshold,
  type ChangeLogQuery,
} from './threshold.dto';

@Controller('thresholds')
export class ThresholdController {
  constructor(private readonly thresholds: ThresholdService) {}

  /** 拨打前读取：SALES / SUPERVISOR / ADMIN 均可。 */
  @Get('effective')
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public effective(@Query('customerId') customerId?: string): Promise<unknown> {
    const id =
      customerId === undefined || customerId === '' ? undefined : parsePositiveId(customerId);
    return this.thresholds.effective(id);
  }

  /** L2 全局：仅 ADMIN。 */
  @Put('global')
  @RequireRoles(ROLE.ADMIN)
  public putGlobal(
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.thresholds.upsert(
      parseUpsertThreshold({
        ...((body ?? {}) as object),
        scopeType: 'GLOBAL',
        scopeId: GLOBAL_THRESHOLD_SCOPE_ID,
      }),
      user,
    );
  }

  /** L3 客户级：ADMIN / SUPERVISOR，限所辖客户。 */
  @Put('customers/:id')
  @RequireRoles(ROLE.ADMIN, ROLE.SUPERVISOR)
  public putCustomer(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.thresholds.upsert(parseCustomerUpsert(parsePositiveId(id), body), user);
  }

  /** 停用客户级配置（不物理删除），自动回落下一级。 */
  @Delete('customers/:id')
  @RequireRoles(ROLE.ADMIN, ROLE.SUPERVISOR)
  public deleteCustomer(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.thresholds.disable(parsePositiveId(id), user);
  }

  /** 变更审计：仅 ADMIN。 */
  @Get('change-logs')
  @RequireRoles(ROLE.ADMIN)
  public changeLogs(
    @Query('scopeType') scopeType?: string,
    @Query('scopeId') scopeId?: string,
    @Query('operatorId') operatorId?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<unknown> {
    const query: ChangeLogQuery = {
      scopeType,
      scopeId: scopeId === undefined ? undefined : Number(scopeId),
      operatorId: operatorId === undefined ? undefined : Number(operatorId),
      limit: limit === undefined ? undefined : Number(limit),
    };
    // user 由全局 guard 注入；控制器签名保留以明确审计主体。
    return this.thresholds.changeLogs(query, user as AuthenticatedUser);
  }
}
