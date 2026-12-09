/** 公共池入口。与 customer 模块的 /customers/pool、/claim 协作，不重复实现抢领。 */

import { Controller, Get, Query } from '@nestjs/common';
import { PoolService } from './pool.service';

@Controller('pool')
export class PoolController {
  constructor(private readonly pool: PoolService) {}

  @Get()
  public list(@Query('limit') limit?: string): Promise<unknown> {
    return this.pool.list(limit === undefined ? 200 : Number(limit));
  }
}
