/** 回流入口：GET /returns（只读留痕）。回流写入由通话判定/状态机在服务端触发。 */

import { Controller, Get, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { ReturnService } from './return.service';
import type { ReturnListQuery } from './return.dto';
import { parsePageParam, withPagination } from '../../common/pagination';

@Controller('returns')
export class ReturnController {
  constructor(private readonly returns: ReturnService) {}

  @Get()
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public list(@Query() query: ReturnListQuery): Promise<unknown> {
    const q = query as ReturnListQuery & { page?: string | number; pageSize?: string | number };
    return withPagination(this.returns.list(query), {
      page: parsePageParam(q.page === undefined ? undefined : String(q.page)),
      pageSize: parsePageParam(q.pageSize === undefined ? undefined : String(q.pageSize)),
    });
  }
}
