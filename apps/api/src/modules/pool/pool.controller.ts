/** 公共池入口。与 customer 模块的 /customers/pool、/claim 协作，不重复实现抢领。 */

import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { parsePageParam, withPagination } from '../../common/pagination';
import { PoolService } from './pool.service';

@Controller('pool')
export class PoolController {
  constructor(private readonly pool: PoolService) {}

  @Get()
  public list(
    @Query('limit') limit?: string,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
    @Query('keyword') keyword?: string,
    @Query('registeredAddress') registeredAddress?: string,
    @Query('industry') industry?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<unknown> {
    const page = parsePageParam(pageRaw);
    const pageSize = parsePageParam(pageSizeRaw);
    // 带分页参数时放宽 source 上限到 1000（仍受 service 的 take≤500 约束）；
    // 不带参数时保持原默认 200，老调用零变化。
    const paged = page !== undefined || pageSize !== undefined;
    const source = this.pool.list(
      paged ? 500 : limit === undefined ? 200 : Math.min(Number(limit), 500),
      { keyword, registeredAddress, industry },
      user,
    );
    return withPagination(source, { page, pageSize });
  }
}
