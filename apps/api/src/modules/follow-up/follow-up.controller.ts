/** 跟进入口：POST /follow-ups、PUT /follow-ups/{id}、GET /follow-ups。 */

import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { parsePageParam, withPagination } from '../../common/pagination';
import { FollowUpService } from './follow-up.service';
import type { CreateFollowUpRequest, UpdateFollowUpRequest } from './follow-up.dto';

@Controller('follow-ups')
export class FollowUpController {
  constructor(private readonly followUps: FollowUpService) {}

  @Post()
  public create(
    @Body() body: CreateFollowUpRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.followUps.create(body, user.id);
  }

  @Put(':id')
  public update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateFollowUpRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.followUps.update(id, body, user.id);
  }

  @Get()
  public list(
    @Query('customerId') customerId?: string,
    @Query('salesId') salesId?: string,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
  ): Promise<unknown> {
    const source = this.followUps.list({
      customerId: customerId === undefined ? undefined : Number(customerId),
      salesId: salesId === undefined ? undefined : Number(salesId),
    });
    return withPagination(source, {
      page: parsePageParam(pageRaw),
      pageSize: parsePageParam(pageSizeRaw),
    });
  }
}
