/** B6 我的模板：Web 侧私有 CRUD（scope=PRIVATE 且 owner 为当前用户）。 */

import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALL_TEMPLATE_TYPES,
  TEMPLATE_PARTITION,
  TEMPLATE_SCOPE,
  type TemplateType,
} from '@keimai/shared';
import {
  createTemplate,
  deleteTemplate,
  listTemplatesPaged,
  updateTemplate,
  type TemplateItem,
} from '../../api/template';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';

const { Paragraph } = Typography;

interface MyTemplateForm {
  title: string;
  type: TemplateType;
  content: string;
}

export function TemplatesMyPage(): ReactElement {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [form] = Form.useForm<MyTemplateForm>();
  const [editing, setEditing] = useState<TemplateItem | null>(null);
  const [open, setOpen] = useState<boolean>(false);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['templates-my'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const query = useQuery({
    queryKey: ['templates-my', page, pageSize],
    queryFn: () => listTemplatesPaged(page, pageSize, TEMPLATE_SCOPE.PRIVATE),
  });
  // CH-25：服务端已按 scope=PRIVATE + 可见性（本人）过滤，分页已是目标子集。
  const rows: readonly TemplateItem[] = query.data?.items ?? [];

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  function openEdit(row: TemplateItem | null): void {
    setEditing(row);
    form.resetFields();
    form.setFieldsValue({
      title: row?.title ?? '',
      type: row?.type ?? ALL_TEMPLATE_TYPES[0],
      content: row?.content ?? '',
    });
    setOpen(true);
  }

  async function submit(): Promise<void> {
    try {
      const values: MyTemplateForm = await form.validateFields();
      if (editing === null) {
        await createTemplate({
          title: values.title,
          type: values.type,
          scope: TEMPLATE_SCOPE.PRIVATE,
          partitionKey: TEMPLATE_PARTITION.GLOBAL,
          content: values.content,
          relationReasonCode: null,
          relationTagIds: null,
          clientRequestId: globalThis.crypto.randomUUID(),
        });
      } else {
        await updateTemplate(editing.id, {
          id: editing.id,
          version: editing.version,
          title: values.title,
          content: values.content,
          changeReason: '我的模板编辑',
          confirmToken: null,
        });
      }
      message.success('模板已保存');
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['templates-my'] });
    } catch (error: unknown) {
      reportError(error, '模板保存失败');
    }
  }

  async function doDelete(id: number): Promise<void> {
    try {
      await deleteTemplate(id);
      message.success('模板已删除');
      void queryClient.invalidateQueries({ queryKey: ['templates-my'] });
    } catch (error: unknown) {
      reportError(error, '删除失败');
    }
  }

  const columns: ColumnsType<TemplateItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '类型', dataIndex: 'type', key: 'type' },
    { title: '标题', dataIndex: 'title', key: 'title' },
    { title: '状态', dataIndex: 'status', key: 'status' },
    { title: '版本', dataIndex: 'version', key: 'version', width: 80 },
    {
      title: '操作',
      key: 'actions',
      render: (_v: unknown, row: TemplateItem) => (
        <Space size="small">
          <Button size="small" onClick={(): void => openEdit(row)}>
            编辑
          </Button>
          <Popconfirm
            title="确认删除？"
            onConfirm={(): void => {
              void doDelete(row.id);
            }}
          >
            <Button size="small" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title="我的模板（私有）"
        extra={
          <Button type="primary" onClick={(): void => openEdit(null)}>
            新建私有模板
          </Button>
        }
      >
        <Paragraph type="secondary">
          仅显示 scope=PRIVATE 且归属当前账号的模板；刷新由 WS 事件驱动。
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
        title={editing === null ? '新建私有模板' : '编辑私有模板'}
        open={open}
        onOk={(): void => {
          void submit();
        }}
        onCancel={(): void => setOpen(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item label="标题" name="title" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="类型" name="type" rules={[{ required: true }]}>
            <Select options={ALL_TEMPLATE_TYPES.map((value) => ({ label: value, value }))} />
          </Form.Item>
          <Form.Item label="正文" name="content" rules={[{ required: true }]}>
            <Input.TextArea rows={4} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
