/** 用户入口。user:manage 仅 ADMIN；角色判定走 RolesGuard(roleAllows)，非字符串序比较。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { ROLE } from '@keimai/shared';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { UserService } from './user.service';
import type { UpdateUserRequest } from './user.dto';

@Controller('users')
@RequireRoles(ROLE.ADMIN)
export class UserController {
  constructor(private readonly users: UserService) {}

  @Get()
  public list(): Promise<unknown> {
    return this.users.list();
  }

  @Put(':id')
  public update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateUserRequest,
  ): Promise<unknown> {
    return this.users.update(id, body);
  }

  @Post(':id/disable')
  public disable(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() operator: AuthenticatedUser,
  ): Promise<unknown> {
    return this.users.disable(id, operator.id);
  }
}
