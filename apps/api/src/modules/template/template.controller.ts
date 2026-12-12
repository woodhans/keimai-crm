/** 模板入口。全部按 id 定位；私有隔离由 service 的 isVisible 保证。 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ROLE,
  createTemplateSchema,
  updateTemplateSchema,
  assignTemplateSchema,
  publishTemplateSchema,
} from '@keimai/shared';
import { RequireRoles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { TemplateService } from './template.service';
import { OwnershipTransferService } from './ownership-transfer.service';
import { SignedUrlService } from './signed-url.service';
import type { ActionRequest, ResolveQuery } from './template.dto';
import { parsePageParam, withPagination } from '../../common/pagination';

@Controller('templates')
export class TemplateController {
  constructor(
    private readonly templates: TemplateService,
    private readonly transfer: OwnershipTransferService,
    private readonly signed: SignedUrlService,
  ) {}

  @Get()
  public list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
    @Query('scope') scope?: string,
  ): Promise<unknown> {
    return withPagination(this.templates.list(actor, scope), {
      page: parsePageParam(pageRaw),
      pageSize: parsePageParam(pageSizeRaw),
    });
  }

  @Get('defaults')
  public defaults(@Query('type') type?: 'VERIFY' | 'INTRO' | 'INTENT'): Promise<unknown> {
    return this.templates.defaults(type);
  }

  @Get('visible')
  public visible(@CurrentUser() actor: AuthenticatedUser): Promise<unknown> {
    return this.templates.visible(actor);
  }

  @Get('resolve')
  public resolve(
    @Query() query: ResolveQuery,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.resolve({
      type: query.type,
      actorId: actor.id,
      manualTemplateId: query.manualTemplateId,
      context: {
        customerName: query.customerName,
        salesName: query.salesName,
        company: query.company,
        product: query.product,
      },
    });
  }

  @Get('admin-custody')
  @RequireRoles(ROLE.ADMIN)
  public custody(
    @Query('page') pageRaw?: string,
    @Query('pageSize') pageSizeRaw?: string,
  ): Promise<unknown> {
    return withPagination(this.templates.adminCustody(), {
      page: parsePageParam(pageRaw),
      pageSize: parsePageParam(pageSizeRaw),
    });
  }

  @Get(':id')
  public detail(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.findById(id, actor);
  }

  @Post()
  public create(@Body() body: unknown, @CurrentUser() actor: AuthenticatedUser): Promise<unknown> {
    return this.templates.create(createTemplateSchema.parse(body), actor);
  }

  @Put(':id')
  public update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.update(id, updateTemplateSchema.parse(body), actor);
  }

  @Delete(':id')
  public remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    return this.templates.remove(id, actor);
  }

  @Get(':id/change-logs')
  public changeLogs(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.templates.listChangeLogs(id);
  }

  @Post(':id/attachments')
  public async attach(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { fileName: string; base64: string },
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    const buffer = Buffer.from(body.base64, 'base64');
    return this.templates.addAttachment(id, body.fileName, buffer, actor);
  }

  /** 附件签名 URL：只下发 URL，不下发 object_key / bucket。 */
  @Get(':id/attachments/:attachmentId/url')
  public async signedUrl(
    @Param('id', ParseIntPipe) id: number,
    @Param('attachmentId', ParseIntPipe) attachmentId: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    const list = await this.templates.attachmentRows(id);
    const row = list.find((item) => item.id === attachmentId);
    if (row === undefined) return null;
    const url = this.signed.sign(
      row.id,
      row.scopeSnapshot,
      row.ownerSnapshot,
      actor.id,
      actor.role,
    );
    return { url };
  }

  @Post(':id/disable')
  public disable(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ActionRequest,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.applyAction(id, 'disable', body, actor);
  }

  @Post(':id/enable')
  public enable(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.applyAction(id, 'enable', {}, actor);
  }

  @Post(':id/force-offline')
  @RequireRoles(ROLE.ADMIN)
  public forceOffline(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ActionRequest,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.applyAction(id, 'force-offline', body, actor);
  }

  @Post(':id/set-default')
  @RequireRoles(ROLE.ADMIN)
  public setDefault(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ActionRequest,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.applyAction(id, 'set-default', body, actor);
  }

  @Post(':id/archive')
  public archive(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    return this.templates.applyAction(id, 'archive', {}, actor);
  }

  /** R-D 三处置：公开 / 指派 SALES / 指派 SUPERVISOR，均需二次确认。 */
  @Post(':id/assign')
  @RequireRoles(ROLE.ADMIN)
  public assign(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    const parsed = assignTemplateSchema.parse(body);
    return this.transfer.dispose({
      templateId: id,
      disposition: parsed.assigneeRole === ROLE.SUPERVISOR ? 'ASSIGN_SUPERVISOR' : 'ASSIGN_SALES',
      assigneeId: parsed.assigneeId,
      confirmToken: parsed.confirmToken,
      changeReason: parsed.changeReason,
      operatorId: actor.id,
      operatorRole: actor.role,
    });
  }

  @Post(':id/publish')
  @RequireRoles(ROLE.ADMIN)
  public publish(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<unknown> {
    const parsed = publishTemplateSchema.parse(body);
    return this.transfer.dispose({
      templateId: id,
      disposition: 'PUBLISH',
      confirmToken: parsed.confirmToken,
      changeReason: parsed.changeReason,
      operatorId: actor.id,
      operatorRole: actor.role,
    });
  }
}
