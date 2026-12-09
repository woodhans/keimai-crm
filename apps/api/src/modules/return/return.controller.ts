/** 回流入口：GET /returns（只读留痕）。回流写入由通话判定/状态机在服务端触发。 */

import { Controller, Get, Query } from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { ReturnService } from './return.service';
import type { ReturnListQuery } from './return.dto';

@Controller('returns')
export class ReturnController {
  constructor(private readonly returns: ReturnService) {}

  @Get()
  @RequireRoles(ROLE.SALES, ROLE.SUPERVISOR, ROLE.ADMIN)
  public list(@Query() query: ReturnListQuery): Promise<unknown> {
    return this.returns.list(query);
  }
}
