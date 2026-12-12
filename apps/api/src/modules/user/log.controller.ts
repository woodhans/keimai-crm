/** GET /logs —— 操作日志只读端点；RBAC 由 RolesGuard + LogService 的 DataScope 双重把关。 */

import { Controller, Get, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { parsePageParam, withPagination } from '../../common/pagination';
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
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
    @CurrentUser() actor?: AuthenticatedUser,
  ): Promise<unknown> {
    // log.dto 硬上限 200（防全表拉取），分页在该上限内切片；total ≤ 200 是既定口径。
    const page = parsePageParam(pageRaw);
    const pageSize = parsePageParam(pageSizeRaw);
    const source = this.logs.list(
      parseLogQuery({ userId, action, target, from, to, limit }),
      actor as AuthenticatedUser,
    );
    return withPagination(source, { page, pageSize });
  }
}
