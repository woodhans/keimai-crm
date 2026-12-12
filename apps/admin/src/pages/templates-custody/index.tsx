/**
 * B6 离职代管处置页（ADMIN 独享）。三处置：公开 PUBLIC / 指派 SALES / 指派 SUPERVISOR。
 * 每项均需二次确认：confirmToken 与 changeReason 必填，与后端 assign/publish schema 对齐。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE } from '@keimai/shared';
import {
  assignTemplate,
  listAdminCustodyPaged,
  publishTemplate,
  type TemplateItem,
} from '../../api/template';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';

const { Paragraph } = Typography;

type Disposition = 'PUBLISH' | 'ASSIGN_SALES' | 'ASSIGN_SUPERVISOR';

interface ConfirmForm {
  confirmToken: string;
  changeReason: string;
  assigneeId?: number;
}

export function TemplatesCustodyPage(): ReactElement {
  const queryClient = useQueryClient();
  const [form] = Form.useForm<ConfirmForm>();
  const [target, setTarget] = useState<{ row: TemplateItem; disposition: Disposition } | null>(
    null,
  );

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['templates-custody'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const query = useQuery({
    queryKey: ['templates-custody', page, pageSize],
    queryFn: () => listAdminCustodyPaged(page, pageSize),
  });
  const rows: readonly TemplateItem[] = query.data?.items ?? [];

  function openDisposition(row: TemplateItem, disposition: Disposition): void {
    setTarget({ row, disposition });
    form.resetFields();
  }

  async function submit(): Promise<void> {
    if (target === null) return;
    try {
      const values: ConfirmForm = await form.validateFields();
      if (target.disposition === 'PUBLISH') {
        await publishTemplate(target.row.id, {
          confirmToken: values.confirmToken,
          changeReason: values.changeReason,
        });
      } else {
        if (values.assigneeId === undefined) {
          message.warning('请填写接收人 ID');
          return;
        }
        await assignTemplate(target.row.id, {
          assigneeId: values.assigneeId,
          assigneeRole: target.disposition === 'ASSIGN_SALES' ? ROLE.SALES : ROLE.SUPERVISOR,
          confirmToken: values.confirmToken,
          changeReason: values.changeReason,
        });
      }
      message.success('处置已生效');
      setTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['templates-custody'] });
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '处置失败');
    }
  }

  const columns: ColumnsType<TemplateItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '类型', dataIndex: 'type', key: 'type' },
    { title: '标题', dataIndex: 'title', key: 'title' },
    {
      title: '移交状态',
      dataIndex: 'transferStatus',
      key: 'transferStatus',
      render: (value: string) => <Tag color="orange">{value}</Tag>,
    },
    {
      title: '原属业务员',
      dataIndex: 'ownerId',
      key: 'ownerId',
      render: (v: number | null) => String(v ?? '—'),
    },
    {
      title: '处置',
      key: 'actions',
      width: 320,
      render: (_v: unknown, row: TemplateItem) => (
        <Space size="small" wrap>
          <Button size="small" type="primary" onClick={(): void => openDisposition(row, 'PUBLISH')}>
            公开 PUBLIC
          </Button>
          <Button size="small" onClick={(): void => openDisposition(row, 'ASSIGN_SALES')}>
            指派 SALES
          </Button>
          <Button size="small" onClick={(): void => openDisposition(row, 'ASSIGN_SUPERVISOR')}>
            指派 SUPERVISOR
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title="离职代管处置（ADMIN 独享）">
        <Alert
          type="warning"
          showIcon
          message="三处置均需二次确认：确认令牌与变更原因必填；指派接收人 ID 必填。操作会写变更留痕。"
        />
        <Paragraph type="secondary">
          公开为 PUBLIC + GLOBAL，is_system_default 恒为 0；指派仍归接收人私有域。
        </Paragraph>
        <Table<TemplateItem>
          rowKey="id"
          columns={columns}
          dataSource={[...rows]}
          loading={query.isLoading}
          pagination={tablePagination({
            page,
            pageSize,
            total: query.data?.total ?? 0,
            onPageChange: setPage,
            onPageSizeChange: setPageSize,
          })}
          size="small"
        />
      </Card>

      <Modal
        title={`二次确认 · ${target?.disposition ?? ''}`}
        open={target !== null}
        onOk={(): void => {
          void submit();
        }}
        onCancel={(): void => setTarget(null)}
      >
        <Paragraph>
          模板 #{target?.row.id ?? 0} / {target?.row.title ?? ''}
        </Paragraph>
        <Form form={form} layout="vertical">
          <Form.Item
            label="确认令牌（二次确认）"
            name="confirmToken"
            rules={[{ required: true, message: '请输入确认令牌' }]}
          >
            <Input placeholder="输入确认令牌以完成二次确认" />
          </Form.Item>
          <Form.Item
            label="变更原因"
            name="changeReason"
            rules={[{ required: true, message: '请填写变更原因' }]}
          >
            <Input.TextArea rows={2} />
          </Form.Item>
          {target !== null && target.disposition !== 'PUBLISH' && (
            <Form.Item
              label="接收人 ID"
              name="assigneeId"
              rules={[{ required: true, message: '请输入接收人 ID' }]}
            >
              <InputNumber min={1} style={{ width: '100%' }} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </Space>
  );
}
