/**
 * CH-76：单条通话备注编辑（沟通记录页 / 客户详情沟通记录共用）。
 * 常用备注与 APP 端一致，点击即填入，保存走 POST /calls/:id/note。
 */

import { Button, Input, Modal, Space, Typography, message } from 'antd';
import { useState, type ReactElement } from 'react';
import { updateCallNote } from '../api/calls';
import { BizError } from '../api/client';

export const QUICK_CALL_NOTES: readonly string[] = [
  '已销号',
  '有购买意向',
  '无人接听',
  '需再联系',
];

interface CallNoteEditorProps {
  readonly callSessionId: number;
  readonly note: string | null;
  /** 保存成功后由父组件刷新列表。 */
  readonly onSaved: () => void;
}

export function CallNoteEditor({ callSessionId, note, onSaved }: CallNoteEditorProps): ReactElement {
  const [open, setOpen] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  function openEditor(): void {
    setDraft(note ?? '');
    setOpen(true);
  }

  async function save(): Promise<void> {
    setSaving(true);
    try {
      await updateCallNote(callSessionId, draft);
      message.success('通话备注已保存');
      setOpen(false);
      onSaved();
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '保存备注失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button size="small" type="link" onClick={openEditor}>
        编辑备注
      </Button>
      <Modal
        title="编辑通话备注"
        open={open}
        onCancel={(): void => setOpen(false)}
        confirmLoading={saving}
        onOk={(): void => {
          void save();
        }}
        okText="保存"
        cancelText="取消"
        width={460}
      >
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          <Typography.Text type="secondary">常用备注：</Typography.Text>
          <Space wrap>
            {QUICK_CALL_NOTES.map((quick) => (
              <Button key={quick} size="small" onClick={(): void => setDraft(quick)}>
                {quick}
              </Button>
            ))}
          </Space>
          <Input.TextArea
            rows={3}
            maxLength={500}
            showCount
            placeholder="填写通话备注（最多 500 字）"
            value={draft}
            onChange={(event): void => setDraft(event.target.value)}
          />
        </Space>
      </Modal>
    </>
  );
}
