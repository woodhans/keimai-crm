/** 用户入口。CH-26：主管/业务员管理，ADMIN 全量 / SUPERVISOR 所辖 / SALES 无权限。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { ROLE } from '@keimai/shared';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { UserService } from './user.service';
import { CreateUserRequest, UpdateUserRequest, UserListQuery } from './user.dto';

@Controller('users')
// CH-26：门槛放宽到 SUPERVISOR（超集含 ADMIN）；SALES 被挡。方法级再按 ADMIN 收口写操作。
@RequireRoles(ROLE.SUPERVISOR, ROLE.ADMIN)
export class UserController {
  constructor(private readonly users: UserService) {}

  /** CH-26：分页列表 + 角色/状态筛选 + 数据范围（ADMIN 全量 / SUPERVISOR 所辖）。 */
  @Get()
  public list(
    @Query() query: UserListQuery,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.listPaged(query, actor);
  }

  /** CH-26：主管下拉（仅 ADMIN，创建业务员时指派用）。 */
  @Get('supervisors')
  @RequireRoles(ROLE.ADMIN)
  public supervisors(): Promise<unknown> {
    return this.users.supervisors();
  }

  /** CH-26：详情（带归属校验）。路由顺序：具体路径须在 :id 之前已满足。 */
  @Get(':id')
  public detail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.getById(id, actor);
  }

  /** CH-26：新增账号（仅 ADMIN；禁止创建 ADMIN）。 */
  @Post()
  @RequireRoles(ROLE.ADMIN)
  public create(
    @Body() body: CreateUserRequest,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.create(body, actor.id);
  }

  /** 编辑（SUPERVISOR 仅所辖业务员，且不可改角色/主管）。 */
  @Put(':id')
  public update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateUserRequest,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.updateScoped(id, body, actor);
  }

  /** 停用（SUPERVISOR 仅所辖业务员）。 */
  @Post(':id/disable')
  public disable(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() operator: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.disableScoped(id, operator);
  }
}
