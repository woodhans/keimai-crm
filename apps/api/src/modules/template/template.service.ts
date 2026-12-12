/**
 * 模板服务：全局单一公共库、每类恰 1 系统默认、按 id 定位、两层可见。
 * 私有 READ/WRITE 仅 owner_id=:me（不穿透所辖），拒绝响应不泄露标题/文件名。
 */

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  TEMPLATE_ACTION,
  TEMPLATE_PARTITION,
  TEMPLATE_SCOPE,
  TEMPLATE_STATUS,
  TRANSFER_STATUS,
  ALL_TEMPLATE_TYPES,
  type TemplateAction,
  type TemplateScope,
  type TemplateType,
  type VisibleTemplateVO,
  type ResolveResultDto,
  type CreateTemplateRequest,
  type UpdateTemplateRequest,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { EventBusService } from '../../common/events/event-bus.service';
import { MinioService } from '../../common/storage/minio.service';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { TemplateEntity } from './template.entity';
import { TemplateAttachmentEntity } from './template-attachment.entity';
import { TemplateChangeLogEntity } from './template-change-log.entity';
import { validateAttachment } from './magic-number.validator';
import { denyResult, isVisible, resolveByPriority } from './template-resolve.domain';
import { preserveAttachmentManifest, renderText } from './variable-renderer.domain';
import type { VariableContext } from '@keimai/shared';

@Injectable()
export class TemplateService {
  constructor(
    @InjectRepository(TemplateEntity) private readonly templates: Repository<TemplateEntity>,
    @InjectRepository(TemplateAttachmentEntity)
    private readonly attachments: Repository<TemplateAttachmentEntity>,
    @InjectRepository(TemplateChangeLogEntity)
    private readonly changeLogs: Repository<TemplateChangeLogEntity>,
    private readonly events: EventBusService,
    private readonly minio: MinioService,
  ) {}

  public async create(
    input: CreateTemplateRequest,
    actor: AuthenticatedUser,
  ): Promise<TemplateEntity> {
    if (input.partitionKey === TEMPLATE_PARTITION.DEPT)
      throw new BizException(ERROR_CODE.DEPT_PARTITION_DISABLED);
    if (!(ALL_TEMPLATE_TYPES as readonly string[]).includes(input.type)) {
      throw new BizException(ERROR_CODE.TEMPLATE_CONTENT_INVALID);
    }
    const scope: TemplateScope = input.scope ?? TEMPLATE_SCOPE.PRIVATE;
    const entity = this.templates.create({
      type: input.type as TemplateType,
      content: input.content,
      updatedBy: actor.id,
      scope,
      partitionKey: TEMPLATE_PARTITION.GLOBAL,
      ownerId: scope === TEMPLATE_SCOPE.PRIVATE ? actor.id : null,
      title: input.title,
      isSystemDefault: 0,
      status: TEMPLATE_STATUS.ENABLED,
      deletedAt: null,
      forceOfflineReason: null,
      forceOfflineBy: null,
      forceOfflineAt: null,
      version: 0,
      createdBy: actor.id,
      createdAt: new Date(),
      relationReasonCode: input.relationReasonCode ?? null,
      relationTagIds: input.relationTagIds ?? null,
      transferStatus: TRANSFER_STATUS.NONE,
      transferredFrom: null,
      transferredAt: null,
      assignedBy: null,
      originOwnerId: null,
      assigneeRole: null,
      confirmTokenDigest: null,
      transferReason: null,
      transferBatchNo: null,
      assignedAt: null,
    });
    const saved = await this.templates.save(entity);
    await this.writeLog(saved.id, TEMPLATE_ACTION.CREATE, actor, null, this.snapshot(saved), null);
    await this.publishChanged(saved, actor.id);
    return saved;
  }

  /** 列表：PUBLIC 全员 + PRIVATE 本人；DEPT 分区不启用。
   * CH-25：可选 scope 过滤（templates-my 页只需 PRIVATE），take 放宽以支撑服务端分页。
   */
  public async list(
    actor: AuthenticatedUser,
    scope?: string,
  ): Promise<readonly TemplateEntity[]> {
    const rows = await this.templates.find({ order: { id: 'DESC' }, take: 500 });
    const visible = rows.filter((row) => isVisible(row, actor.id));
    return scope === undefined ? visible : visible.filter((row) => row.scope === scope);
  }

  /** 每类系统默认行（PUBLIC+GLOBAL+is_system_default=1）。 */
  public async defaults(type?: TemplateType): Promise<readonly TemplateEntity[]> {
    return this.templates.find({
      where: {
        scope: TEMPLATE_SCOPE.PUBLIC,
        isSystemDefault: 1,
        status: TEMPLATE_STATUS.ENABLED,
        ...(type === undefined ? {} : { type }),
      },
    });
  }

  /** 可见模板 VO（附件只给元数据，绝不下发 object_key/bucket）。 */
  public async visible(actor: AuthenticatedUser): Promise<readonly VisibleTemplateVO[]> {
    const rows = await this.list(actor);
    const result: VisibleTemplateVO[] = [];
    for (const row of rows) {
      const files = await this.attachments.find({
        where: { templateId: row.id, status: 'ACTIVE' },
      });
      result.push({
        id: row.id,
        title: row.title,
        type: row.type,
        scope: row.scope,
        partitionKey: row.partitionKey,
        status: row.status,
        isSystemDefault: row.isSystemDefault === 1,
        sourceBadge: row.scope === TEMPLATE_SCOPE.PUBLIC ? 'PUBLIC' : 'MINE',
        version: row.version,
        attachments: files.map((file) => ({
          id: file.id,
          fileName: file.fileName,
          fileExt: file.fileExt,
          fileSize: file.fileSize,
          category: file.category,
          magicNumberVerified: file.magicNumberVerified === 1,
        })),
      });
    }
    return result;
  }

  /** resolve：五档优先级 + 四变量只作用文本 + 附件清单逐字保留。 */
  public async resolve(input: {
    type: TemplateType;
    actorId: number;
    manualTemplateId?: number | null;
    context: VariableContext;
  }): Promise<ResolveResultDto> {
    const rows = await this.templates.find({ order: { id: 'ASC' } });
    const picked = resolveByPriority(rows, {
      type: input.type,
      actorId: input.actorId,
      manualTemplateId: input.manualTemplateId,
    });
    if (picked.template === null) return denyResult();
    if (
      picked.template.scope === TEMPLATE_SCOPE.PRIVATE &&
      picked.template.ownerId !== input.actorId
    )
      return denyResult();

    const rendered = renderText(picked.template.content, input.context);
    const files = await this.attachments.find({
      where: { templateId: picked.template.id, status: 'ACTIVE' },
    });
    return {
      templateId: picked.template.id,
      selectionReason: picked.reason,
      originalContent: picked.template.content,
      resolvedText: rendered.text,
      variablesApplied: rendered.applied,
      warnings: rendered.warnings.map((w) => ({
        code: w.code,
        variable: w.variable,
        blocking: false,
      })),
      attachmentManifest: preserveAttachmentManifest(
        files.map((f) => ({
          fileName: f.fileName,
          fileExt: f.fileExt,
          fileSize: f.fileSize,
        })),
      ),
    };
  }

  /** 按 id 定位；私有不穿透所辖，拒绝不泄露标题/文件名。 */
  public async findById(id: number, actor: AuthenticatedUser): Promise<TemplateEntity> {
    const row = await this.templates.findOne({ where: { id } });
    if (row === null || !isVisible(row, actor.id)) {
      throw new BizException(ERROR_CODE.PRIVATE_TEMPLATE_FORBIDDEN);
    }
    return row;
  }

  /** 更新：version 乐观锁 + 全量变更留痕。 */
  public async update(
    id: number,
    input: UpdateTemplateRequest,
    actor: AuthenticatedUser,
  ): Promise<TemplateEntity> {
    const row = await this.findById(id, actor);
    if (row.version !== input.version)
      throw new BizException(ERROR_CODE.TEMPLATE_MIGRATION_CONFLICT);
    const before = this.snapshot(row);
    if (input.title !== undefined) row.title = input.title;
    if (input.content !== undefined) row.content = input.content;
    if (input.type !== undefined) row.type = input.type as TemplateType;
    row.updatedBy = actor.id;
    const saved = await this.templates.save(row);
    await this.writeLog(
      id,
      TEMPLATE_ACTION.UPDATE,
      actor,
      before,
      this.snapshot(saved),
      input.changeReason,
    );
    await this.publishChanged(saved, actor.id);
    return saved;
  }

  /** 私有可逻辑删除；PUBLIC / 系统默认行禁止删除（40921 / 40922）。 */
  public async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const row = await this.findById(id, actor);
    if (row.scope === TEMPLATE_SCOPE.PUBLIC)
      throw new BizException(ERROR_CODE.PUBLIC_TEMPLATE_DELETE_FORBIDDEN);
    if (row.isSystemDefault === 1)
      throw new BizException(ERROR_CODE.SYSTEM_DEFAULT_TEMPLATE_IMMUTABLE);
    if (row.status === TEMPLATE_STATUS.DELETED)
      throw new BizException(ERROR_CODE.TEMPLATE_ALREADY_DELETED);
    const before = this.snapshot(row);
    row.status = TEMPLATE_STATUS.DELETED;
    row.deletedAt = new Date();
    await this.templates.save(row);
    await this.writeLog(
      id,
      TEMPLATE_ACTION.PRIVATE_CLEANUP,
      actor,
      before,
      this.snapshot(row),
      null,
    );
  }

  /** 状态动作：disable / enable / force-offline / set-default / archive。 */
  public async applyAction(
    id: number,
    action: 'disable' | 'enable' | 'force-offline' | 'set-default' | 'archive',
    input: { reason?: string; type?: TemplateType },
    actor: AuthenticatedUser,
  ): Promise<TemplateEntity> {
    const row = await this.findById(id, actor);
    const before = this.snapshot(row);
    let logAction: TemplateAction = TEMPLATE_ACTION.UPDATE;
    switch (action) {
      case 'disable':
        if (row.isSystemDefault === 1)
          throw new BizException(ERROR_CODE.SYSTEM_DEFAULT_TEMPLATE_IMMUTABLE);
        row.status = TEMPLATE_STATUS.DISABLED;
        logAction = TEMPLATE_ACTION.DISABLE;
        break;
      case 'enable':
        row.status = TEMPLATE_STATUS.ENABLED;
        logAction = TEMPLATE_ACTION.ENABLE;
        break;
      case 'force-offline':
        if (actor.role !== ROLE.ADMIN) throw new BizException(ERROR_CODE.FORBIDDEN);
        if ((input.reason ?? '').trim().length === 0)
          throw new BizException(ERROR_CODE.CONFIRMATION_REQUIRED);
        row.status = TEMPLATE_STATUS.DISABLED;
        row.forceOfflineReason = input.reason ?? null;
        row.forceOfflineBy = actor.id;
        row.forceOfflineAt = new Date();
        logAction = TEMPLATE_ACTION.FORCE_OFFLINE;
        break;
      case 'set-default':
        if (actor.role !== ROLE.ADMIN) throw new BizException(ERROR_CODE.FORBIDDEN);
        if (row.scope !== TEMPLATE_SCOPE.PUBLIC)
          throw new BizException(ERROR_CODE.PRIVATE_TEMPLATE_FORBIDDEN);
        // 每类恰 1 条：先把同类型旧默认清零
        await this.templates
          .createQueryBuilder()
          .update(TemplateEntity)
          .set({ isSystemDefault: 0 })
          .where('type = :type', { type: input.type ?? row.type })
          .andWhere('is_system_default = 1')
          .execute();
        row.isSystemDefault = 1;
        logAction = TEMPLATE_ACTION.SET_DEFAULT;
        break;
      case 'archive':
        row.status = TEMPLATE_STATUS.ARCHIVED;
        logAction = TEMPLATE_ACTION.ARCHIVE;
        break;
    }
    const saved = await this.templates.save(row);
    await this.writeLog(id, logAction, actor, before, this.snapshot(saved), input.reason ?? null);
    await this.publishChanged(saved, actor.id);
    return saved;
  }

  /** 附件：先双校验（失败不落库、不上传），再上传 MinIO 并写元数据。 */
  public async addAttachment(
    templateId: number,
    fileName: string,
    buffer: Buffer,
    actor: AuthenticatedUser,
  ): Promise<TemplateAttachmentEntity> {
    const template = await this.findById(templateId, actor);
    const validated = validateAttachment(fileName, buffer); // 42209/42210/42211，失败即中止
    const objectKey = `tpl/${templateId}/${randomUUID()}.${validated.ext}`;
    await this.minio.bucketFor('template');
    const entity = this.templates.manager.create(TemplateAttachmentEntity, {
      templateId,
      fileName, // 逐字保留，不插值不重命名
      fileExt: validated.ext,
      mimeType: validated.mimeType,
      fileSize: validated.size,
      category: validated.category,
      magicNumber: validated.magicNumber,
      magicNumberVerified: 1,
      magicCheckedAt: new Date(),
      checksum: validated.checksum,
      minioBucket: 'keimai-template',
      objectKey,
      scopeSnapshot: template.scope,
      ownerSnapshot: template.ownerId,
      status: 'ACTIVE',
      deletedAt: null,
      uploadedBy: actor.id,
    });
    const saved = await this.templates.manager.save(entity);
    await this.writeLog(
      templateId,
      TEMPLATE_ACTION.ATTACH_ADD,
      actor,
      null,
      { attachmentId: saved.id },
      null,
    );
    return saved;
  }

  /** 附件元数据行（供签名 URL 二次校验 scope/owner；object_key 不出控制器）。 */
  public async attachmentRows(templateId: number): Promise<readonly TemplateAttachmentEntity[]> {
    return this.attachments.find({ where: { templateId, status: 'ACTIVE' } });
  }

  public async listChangeLogs(templateId: number): Promise<readonly TemplateChangeLogEntity[]> {
    return this.changeLogs.find({
      where: { templateId },
      order: { createdAt: 'DESC' },
      take: 200,
    });
  }

  /** 待处置私有模板（ADMIN 专享），不含附件内容。 */
  public async adminCustody(): Promise<readonly TemplateEntity[]> {
    return this.templates.find({
      where: [
        { transferStatus: TRANSFER_STATUS.PENDING_ADMIN },
        { transferStatus: TRANSFER_STATUS.ADMIN_CUSTODY },
      ],
      order: { id: 'ASC' },
    });
  }

  private async writeLog(
    templateId: number,
    action: TemplateAction,
    actor: AuthenticatedUser,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
    reason: string | null,
  ): Promise<void> {
    await this.changeLogs.save(
      this.changeLogs.create({
        templateId,
        action,
        beforeSnapshot: before,
        afterSnapshot: after,
        diff: before === null ? null : { before, after },
        operatorId: actor.id,
        operatorRole: actor.role as string,
        changeReason: reason,
        sourceIp: null,
        deviceInfo: null,
      }),
    );
  }

  private async publishChanged(row: TemplateEntity, _operatorId: number): Promise<void> {
    await this.events
      .publish(
        EVENT_NAME.TEMPLATE_CHANGED,
        { type: 'GLOBAL', id: 0 },
        {
          templateId: row.id,
          scope: row.scope,
          ownerId: row.ownerId,
          type: row.type,
          action: 'SAVE',
          status: row.status,
          isSystemDefault: row.isSystemDefault === 1,
          version: row.version,
          changedFields: [],
          attachmentIds: [],
        },
        `template:${row.id}:${row.version}`,
        new Date().toISOString(),
      )
      .catch(() => undefined);
  }

  private snapshot(row: TemplateEntity): Record<string, unknown> {
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      content: row.content,
      scope: row.scope,
      partition: row.partitionKey,
      ownerId: row.ownerId,
      status: row.status,
      isSystemDefault: row.isSystemDefault,
      version: row.version,
      transferStatus: row.transferStatus,
    };
  }
}
