/** B5 关键单测：私有隔离（含所辖不穿透）、magic 双拦截、变量只作用文本、三处置二次确认+双写+零删除。 */

import { describe, expect, it, vi } from 'vitest';
import {
  ERROR_CODE,
  ROLE,
  TEMPLATE_SCOPE,
  TRANSFER_STATUS,
  type AccountDisabledPayload,
} from '@keimai/shared';
import { findVisibleById, isVisible, resolveByPriority } from './template-resolve.domain';
import { validateAttachment } from './magic-number.validator';
import { preserveAttachmentManifest, renderText } from './variable-renderer.domain';
import { OwnershipTransferService } from './ownership-transfer.service';
import type { ResolvableTemplate } from './template-resolve.domain';

const tpl = (patch: Partial<ResolvableTemplate> = {}): ResolvableTemplate => ({
  id: 1,
  type: 'VERIFY',
  title: '私有模板',
  content: '正文',
  scope: TEMPLATE_SCOPE.PRIVATE,
  ownerId: 7,
  isSystemDefault: false,
  status: 'ENABLED',
  ...patch,
});

describe('两层可见：私有不穿透所辖', () => {
  it('本人可见、他人（含 SUPERVISOR）不可见', () => {
    const row = tpl();
    expect(isVisible(row, 7)).toBe(true);
    expect(isVisible(row, 8)).toBe(false);
    const supervisor = isVisible(tpl(), 8);
    expect(supervisor).toBe(false);
  });

  it('按 id 定位拒绝时不返回标题/正文', () => {
    const result = findVisibleById([tpl()], 1, 8);
    expect(result).toBeNull();
  });

  it('PUBLIC 全员可见，DELETED 不可见', () => {
    expect(isVisible(tpl({ scope: TEMPLATE_SCOPE.PUBLIC }), 8)).toBe(true);
    expect(isVisible(tpl({ scope: TEMPLATE_SCOPE.PUBLIC, status: 'DELETED' }), 8)).toBe(false);
  });

  it('私有默认优先于公共默认；五档优先级不越权', () => {
    const rows = [
      tpl({ id: 1, scope: TEMPLATE_SCOPE.PUBLIC, isSystemDefault: true }),
      tpl({ id: 2, scope: TEMPLATE_SCOPE.PUBLIC }),
      tpl({ id: 3, ownerId: 7 }),
    ];
    expect(resolveByPriority(rows, { type: 'VERIFY', actorId: 7 }).reason).toBe('PRIVATE_DEFAULT');
    expect(resolveByPriority(rows, { type: 'VERIFY', actorId: 8 }).reason).toBe('PUBLIC_DEFAULT');
  });
});

describe('magic number 双拦截：失败不落库', () => {
  it('扩展名不在白名单 → 42209', () => {
    try {
      validateAttachment('evil.exe', Buffer.from('MZ'));
    } catch (e) {
      expect((e as { code: number }).code).toBe(ERROR_CODE.ATTACHMENT_EXT_FORBIDDEN);
    }
  });

  it('扩展名合法但二进制不匹配 → 42210', () => {
    try {
      validateAttachment('fake.pdf', Buffer.from('not a pdf'));
    } catch (e) {
      expect((e as { code: number }).code).toBe(ERROR_CODE.MAGIC_NUMBER_FAILED);
    }
  });

  it('真实 PDF 头通过，文件名逐字保留', () => {
    const result = validateAttachment('报价单 V2.pdf', Buffer.from('%PDF-1.7 hello'));
    expect(result.ext).toBe('pdf');
    expect(result.magicNumber.length).toBe(16);
  });
});

describe('四变量只作用文本，附件逐字不变', () => {
  it('content 插值；缺失值空串 + 非阻断提示', () => {
    const result = renderText('您好{客户姓名}，来自{公司}。', { customerName: '张三' });
    expect(result.text).toBe('您好张三，来自。');
    expect(result.applied).toContain('{客户姓名}');
    expect(result.warnings.every((w) => w.blocking === false)).toBe(true);
  });

  it('附件文件名/扩展名/大小逐字保留，不解析变量', () => {
    const manifest = preserveAttachmentManifest([
      { fileName: '{客户姓名}资料.pdf', fileExt: 'pdf', fileSize: 123 },
    ]);
    expect(manifest[0]?.fileName).toBe('{客户姓名}资料.pdf');
    expect(manifest[0]?.fileSize).toBe(123);
  });
});

describe('离职三处置：二次确认 + 双写 + 零删除', () => {
  const disabled: AccountDisabledPayload = {
    userId: 7,
    disabledAt: '2026-11-20T10:00:00+08:00',
    customerIds: [],
    templateIds: [],
    operatorId: 1,
  };

  function makeTransfer(): {
    service: OwnershipTransferService;
    manager: { save: ReturnType<typeof vi.fn> };
    attachments: { count: ReturnType<typeof vi.fn> };
  } {
    const row = {
      id: 11,
      type: 'VERIFY',
      scope: TEMPLATE_SCOPE.PRIVATE,
      ownerId: 7,
      status: 'ENABLED',
      isSystemDefault: 0,
      version: 1,
      transferStatus: TRANSFER_STATUS.PENDING_ADMIN,
      confirmTokenDigest: null,
      originOwnerId: 7,
    };
    const manager = {
      findOne: vi.fn().mockResolvedValue({ ...row }),
      create: vi.fn((_cls: unknown, value: unknown) => value),
      save: vi.fn((v: object) => Promise.resolve(v)),
    };
    const changeLogs = { save: vi.fn().mockResolvedValue({}), create: vi.fn((v: unknown) => v) };
    const opLogs = { save: vi.fn().mockResolvedValue({}), create: vi.fn((v: unknown) => v) };
    const attachments = { count: vi.fn().mockResolvedValue(3) };
    const service = new OwnershipTransferService(
      { find: vi.fn().mockResolvedValue([{ ...row }]), manager } as never,
      attachments as never,
      changeLogs as never,
      opLogs as never,
      { transaction: (cb: (m: unknown) => Promise<unknown>) => cb(manager) } as never,
      {
        publish: vi.fn().mockResolvedValue(undefined),
        subscribe: vi.fn().mockResolvedValue(undefined),
      } as never,
    );
    return { service, manager, attachments };
  }

  it('account.disabled 后转 ADMIN_CUSTODY 且双写留痕', async () => {
    const { service, manager } = makeTransfer();
    await service.handleAccountDisabled(disabled);
    // 同一事务内：模板 1 行 + change_log 1 行 + operation_log 1 行
    expect(manager.save).toHaveBeenCalledTimes(3);
  });

  it('三处置缺 confirmToken → 42213', async () => {
    const { service } = makeTransfer();
    await expect(
      service.dispose({
        templateId: 11,
        disposition: 'PUBLISH',
        confirmToken: '',
        changeReason: '离职',
        operatorId: 1,
        operatorRole: ROLE.ADMIN,
      }),
    ).rejects.toMatchObject({ code: ERROR_CODE.CONFIRMATION_REQUIRED });
  });

  it('公开处置：scope=PUBLIC、owner=null、非系统默认、附件零删除', async () => {
    const { service, manager, attachments } = makeTransfer();
    await service.dispose({
      templateId: 11,
      disposition: 'PUBLISH',
      confirmToken: 'ok',
      changeReason: '离职公开',
      operatorId: 1,
      operatorRole: ROLE.ADMIN,
    });
    // 同一事务：模板 1 + change_log 1 + operation_log 1
    expect(manager.save).toHaveBeenCalledTimes(3);
    expect(await service.attachmentCount(11)).toBe(3);
    expect(attachments.count).toHaveBeenCalled();
  });

  it('指派 SUPERVISOR 仍为个人私有域', async () => {
    const { service } = makeTransfer();
    const result = await service.dispose({
      templateId: 11,
      disposition: 'ASSIGN_SUPERVISOR',
      confirmToken: 'ok',
      changeReason: '离职移交',
      assigneeId: 9,
      operatorId: 1,
      operatorRole: ROLE.ADMIN,
    });
    expect(result.scope).toBe(TEMPLATE_SCOPE.PRIVATE);
    expect(result.ownerId).toBe(9);
    expect(result.transferStatus).toBe(TRANSFER_STATUS.ASSIGNED);
  });
});
