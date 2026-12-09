/**
 * 离职接管与三处置（MG3 / R-D）。消费 B1 的 account.disabled：
 * 私有模板 → ADMIN_CUSTODY → （公开 PUBLIC / 指派 SALES / 指派 SUPERVISOR）。
 * 三处置均需二次确认（42213）+ tpl_change_log / sys_operation_log 双写 + 附件零删除。
 */

import { createHash, randomUUID } from 'node:crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  TEMPLATE_ACTION,
  TEMPLATE_SCOPE,
  TRANSFER_STATUS,
  type AccountDisabledPayload,
  type EventEnvelope,
  type Role,
  type TransferStatus,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { EventBusService } from '../../common/events/event-bus.service';
import { OperationLogEntity } from '../user/operation-log.entity';
import { TemplateAttachmentEntity } from './template-attachment.entity';
import { TemplateChangeLogEntity } from './template-change-log.entity';
import { TemplateEntity } from './template.entity';

export const DISPOSITION = {
  PUBLISH: 'PUBLISH',
  ASSIGN_SALES: 'ASSIGN_SALES',
  ASSIGN_SUPERVISOR: 'ASSIGN_SUPERVISOR',
} as const;
export type Disposition = (typeof DISPOSITION)[keyof typeof DISPOSITION];

export interface DisposeInput {
  readonly templateId: number;
  readonly disposition: Disposition;
  readonly confirmToken: string;
  readonly changeReason: string;
  readonly operatorId: number;
  readonly operatorRole: Role;
  /** 指派处置必填。 */
  readonly assigneeId?: number;
}

export function tokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class OwnershipTransferService implements OnModuleInit {
  constructor(
    @InjectRepository(TemplateEntity) private readonly templates: Repository<TemplateEntity>,
    @InjectRepository(TemplateAttachmentEntity)
    private readonly attachments: Repository<TemplateAttachmentEntity>,
    @InjectRepository(TemplateChangeLogEntity)
    private readonly changeLogs: Repository<TemplateChangeLogEntity>,
    @InjectRepository(OperationLogEntity)
    private readonly operationLogs: Repository<OperationLogEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventBusService,
  ) {}

  /** 订阅共享事件总线；订阅失败不阻断启动（Redis 不可用时本模块仍可读）。 */
  public onModuleInit(): void {
    void this.events
      .subscribe((raw: string) => {
        try {
          const envelope = JSON.parse(raw) as EventEnvelope<AccountDisabledPayload>;
          if (envelope.eventName === EVENT_NAME.ACCOUNT_DISABLED) {
            void this.handleAccountDisabled(envelope.payload);
          }
        } catch {
          // 非本模块事件或格式异常：忽略，不影响其它消费者
        }
      })
      .catch(() => undefined);
  }

  /** account.disabled → 该用户所有 PRIVATE 模板转 ADMIN_CUSTODY；附件零删除。 */
  public async handleAccountDisabled(payload: AccountDisabledPayload): Promise<readonly number[]> {
    const rows = await this.templates.find({
      where: {
        ownerId: payload.userId,
        scope: TEMPLATE_SCOPE.PRIVATE,
      },
    });
    const batchNo = `TRANSFER-${payload.userId}-${Date.now()}`;
    const affected: number[] = [];

    await this.dataSource.transaction(async (manager) => {
      for (const row of rows) {
        const before = this.snapshot(row);
        row.transferStatus = TRANSFER_STATUS.PENDING_ADMIN;
        row.originOwnerId = payload.userId;
        row.transferredFrom = payload.userId;
        row.transferredAt = new Date(payload.disabledAt);
        row.transferBatchNo = batchNo;
        row.confirmTokenDigest = tokenDigest(randomUUID()); // 处置时需运营重新下发令牌
        await manager.save(row);

        const log = manager.create(TemplateChangeLogEntity, {
          templateId: row.id,
          action: TEMPLATE_ACTION.OWNERSHIP_TRANSFER,
          beforeSnapshot: before,
          afterSnapshot: this.snapshot(row),
          diff: { transferStatus: [TRANSFER_STATUS.NONE, TRANSFER_STATUS.PENDING_ADMIN] },
          operatorId: payload.operatorId,
          operatorRole: 'SYSTEM',
          changeReason: 'account.disabled',
          sourceIp: null,
          deviceInfo: null,
        });
        await manager.save(log);

        const op = manager.create(OperationLogEntity, {
          userId: payload.operatorId,
          action: 'TEMPLATE_OWNERSHIP_PENDING',
          target: 'tpl_template',
          detail: { templateId: row.id, disabledUserId: payload.userId, batchNo },
          ip: null,
          bizType: 'TEMPLATE',
          bizId: row.id,
        });
        await manager.save(op);
        affected.push(row.id);
      }
    });

    if (affected.length > 0) {
      await this.events.publish(
        EVENT_NAME.TEMPLATE_OWNERSHIP_TRANSFERRED,
        { type: 'USER', id: payload.operatorId },
        {
          templateId: affected[0] ?? 0,
          originOwnerId: payload.userId,
          custodyOwnerId: payload.operatorId,
          transferStatus: TRANSFER_STATUS.PENDING_ADMIN,
          scope: TEMPLATE_SCOPE.PRIVATE,
          assigneeId: null,
          assigneeRole: null,
          operatorId: payload.operatorId,
          changeReason: 'account.disabled',
          version: 0,
          attachmentIds: [],
        },
        batchNo,
        payload.disabledAt,
      );
    }
    return affected;
  }

  /** 三处置。二次确认失败一律 42213；全程不改附件状态、不删附件。 */
  public async dispose(input: DisposeInput): Promise<TemplateEntity> {
    if (input.confirmToken.trim().length === 0 || input.changeReason.trim().length === 0) {
      throw new BizException(ERROR_CODE.CONFIRMATION_REQUIRED);
    }
    if (
      input.disposition === DISPOSITION.ASSIGN_SALES ||
      input.disposition === DISPOSITION.ASSIGN_SUPERVISOR
    ) {
      if (input.assigneeId === undefined || input.assigneeId <= 0) {
        throw new BizException(ERROR_CODE.CONFIRMATION_REQUIRED);
      }
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const row = await manager.findOne(TemplateEntity, { where: { id: input.templateId } });
      if (row === null) throw new BizException(ERROR_CODE.NOT_FOUND);
      if (
        row.transferStatus !== TRANSFER_STATUS.PENDING_ADMIN &&
        row.transferStatus !== TRANSFER_STATUS.ADMIN_CUSTODY
      ) {
        throw new BizException(ERROR_CODE.TEMPLATE_MIGRATION_CONFLICT);
      }
      if (
        row.confirmTokenDigest !== null &&
        row.confirmTokenDigest !== tokenDigest(input.confirmToken)
      ) {
        throw new BizException(ERROR_CODE.CONFIRMATION_REQUIRED);
      }
      const before = this.snapshot(row);

      if (input.disposition === DISPOSITION.PUBLISH) {
        row.scope = TEMPLATE_SCOPE.PUBLIC;
        row.ownerId = null;
        row.isSystemDefault = 0; // 公开不等于系统默认
        row.transferStatus = TRANSFER_STATUS.NONE; // 公开不进入 ASSIGNED
        row.assigneeRole = null;
      } else {
        row.scope = TEMPLATE_SCOPE.PRIVATE; // SUPERVISOR 接收也归个人私有域
        row.ownerId = input.assigneeId ?? null;
        row.transferStatus = TRANSFER_STATUS.ASSIGNED;
        row.assigneeRole =
          input.disposition === DISPOSITION.ASSIGN_SALES ? ROLE.SALES : ROLE.SUPERVISOR;
      }
      row.transferStatus = row.transferStatus as TransferStatus;
      row.confirmTokenDigest = null;
      row.transferReason = input.changeReason;
      row.assignedBy = input.operatorId;
      row.assignedAt = new Date();
      // 状态不变，附件不删（R-D 铁律）
      await manager.save(row);

      await manager.save(
        manager.create(TemplateChangeLogEntity, {
          templateId: row.id,
          action:
            input.disposition === DISPOSITION.PUBLISH
              ? TEMPLATE_ACTION.PUBLISH
              : TEMPLATE_ACTION.ASSIGN,
          beforeSnapshot: before,
          afterSnapshot: this.snapshot(row),
          diff: { disposition: input.disposition, scope: row.scope, ownerId: row.ownerId },
          operatorId: input.operatorId,
          operatorRole: input.operatorRole,
          changeReason: input.changeReason,
          sourceIp: null,
          deviceInfo: null,
        }),
      );
      await manager.save(
        manager.create(OperationLogEntity, {
          userId: input.operatorId,
          action: 'TEMPLATE_DISPOSITION',
          target: 'tpl_template',
          detail: {
            templateId: row.id,
            disposition: input.disposition,
            assigneeId: input.assigneeId ?? null,
          },
          ip: null,
          bizType: 'TEMPLATE',
          bizId: row.id,
        }),
      );
      return row;
    });

    await this.events.publish(
      EVENT_NAME.TEMPLATE_OWNERSHIP_TRANSFERRED,
      { type: 'USER', id: input.operatorId },
      {
        templateId: result.id,
        originOwnerId: result.originOwnerId ?? 0,
        custodyOwnerId: input.operatorId,
        transferStatus: result.transferStatus,
        scope: result.scope,
        assigneeId: result.ownerId,
        assigneeRole: result.assigneeRole as Role | null,
        operatorId: input.operatorId,
        changeReason: input.changeReason,
        version: result.version,
        attachmentIds: [],
      },
      `dispose:${result.id}:${randomUUID()}`,
      new Date().toISOString(),
    );
    return result;
  }

  /** 附件零删除自证：移交与三处置均不得改附件状态或行数。 */
  public async attachmentCount(templateId: number): Promise<number> {
    return this.attachments.count({ where: { templateId } });
  }

  private snapshot(row: TemplateEntity): Record<string, unknown> {
    return {
      id: row.id,
      type: row.type,
      title: row.title,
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
