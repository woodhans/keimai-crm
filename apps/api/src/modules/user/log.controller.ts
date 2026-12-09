/** GET /logs —— 操作日志只读端点；RBAC 由 RolesGuard + LogService 的 DataScope 双重把关。 */

import { Controller, Get, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { LogService } from './log.service';
import { parseLogQuery } from './log.dto';

@Controller('logs')
@RequireRoles(ROLE.SUPERVISOR, ROLE.ADMIN)
export class LogController {
  constructor(private readonly logs: LogService) {}

  @Get()
  public list(
    @Query('userId') userId?: string,
    @Query('action') action?: string,
    @Query('target') target?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @CurrentUser() actor?: AuthenticatedUser,
  ): Promise<unknown> {
    return this.logs.list(
      parseLogQuery({ userId, action, target, from, to, limit }),
      actor as AuthenticatedUser,
    );
  }
}
