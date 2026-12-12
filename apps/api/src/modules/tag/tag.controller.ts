/** 标签入口。系统标签只有 GET，无任何 POST/PUT/DELETE。 */

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Delete,
  Query,
} from '@nestjs/common';
import { ROLE } from '@keimai/shared';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { TagService } from './tag.service';
import type { CreateDictionaryRequest, RemoveTagRequest, UpdateDictionaryRequest } from './tag.dto';
import { parsePageParam, withPagination } from '../../common/pagination';

@Controller('tags')
export class TagController {
  constructor(private readonly tags: TagService) {}

  @Get('dictionary')
  public dictionary(
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
  ): Promise<unknown> {
    return withPagination(this.tags.dictionary(), {
      page: parsePageParam(pageRaw),
      pageSize: parsePageParam(pageSizeRaw),
    });
  }

  /** 系统标签只读视图；按 customerId 查询，无任何写入口。 */
  @Get('system')
  public system(@Query('customerId', ParseIntPipe) customerId: number): Promise<unknown> {
    return this.tags.listSystemTags(customerId);
  }

  @Post('dictionary')
  @RequireRoles(ROLE.ADMIN)
  public create(
    @Body() body: CreateDictionaryRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.tags.createDictionary(body, user.id);
  }

  @Put('dictionary/:id')
  @RequireRoles(ROLE.ADMIN)
  public update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateDictionaryRequest,
  ): Promise<unknown> {
    return this.tags.updateDictionary(id, body);
  }

  @Delete('dictionary/:id')
  @RequireRoles(ROLE.ADMIN)
  public delete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Query('reason') reason = '后台删除',
  ): Promise<void> {
    return this.tags.deleteDictionary(id, user.id, reason);
  }
}

/** 客户维度标签（挂在 /customers 下，避免与 /tags 路由冲突）。 */
@Controller('customers/:id/tags')
export class CustomerTagController {
  constructor(private readonly tags: TagService) {}

  @Get()
  public list(@Param('id', ParseIntPipe) customerId: number): Promise<unknown> {
    return this.tags.customerTags(customerId);
  }

  @Post()
  public attach(
    @Param('id', ParseIntPipe) customerId: number,
    @Body() body: { tags: ReadonlyArray<{ tagId: number; value?: string | null }> },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<unknown> {
    return this.tags.attachBizTags(customerId, body.tags, user.id);
  }

  @Post('remove')
  public remove(
    @Param('id', ParseIntPipe) customerId: number,
    @Body() body: RemoveTagRequest,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.tags.removeBizTag(
      customerId,
      body.tagInstanceId,
      user.id,
      body.reason ?? '后台移除',
    );
  }
}
