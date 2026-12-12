/**
 * B6 公共模板库：三类 / 默认兜底 / 变更历史；A/S 对等写、SALES 只读。
 * 附件上传走 base64 → 服务端落对象存储，下载只拿签名 URL（不下发 object_key/bucket）。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ALL_TEMPLATE_TYPES,
  ROLE,
  TEMPLATE_PARTITION,
  TEMPLATE_SCOPE,
  roleAllows,
  type TemplateType,
} from '@keimai/shared';
import {
  addAttachment,
  createTemplate,
  deleteTemplate,
  getAttachmentUrl,
  listChangeLogs,
  listDefaults,
  listTemplatesPaged,
  templateAction,
  updateTemplate,
  type ChangeLogItem,
  type TemplateItem,
} from '../../api/template';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';

const { Paragraph, Text } = Typography;

interface TemplateFormValues {
  title: string;
  type: TemplateType;
  scope: string;
  partitionKey: string;
  content: string;
}

export function TemplatesPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const canWrite: boolean = role !== null && roleAllows(role, ROLE.SUPERVISOR);
  const isAdmin: boolean = role !== null && roleAllows(role, ROLE.ADMIN);
  const queryClient = useQueryClient();
  const [form] = Form.useForm<TemplateFormValues>();
  const [editing, setEditing] = useState<TemplateItem | null>(null);
  const [open, setOpen] = useState<boolean>(false);
  const [changeLogs, setChangeLogs] = useState<readonly ChangeLogItem[]>([]);
  const [logsOpen, setLogsOpen] = useState<boolean>(false);
  const [attachmentTarget, setAttachmentTarget] = useState<TemplateItem | null>(null);
  const [attachmentId, setAttachmentId] = useState<number | null>(null);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['templates'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const query = useQuery({
    queryKey: ['templates', page, pageSize],
    queryFn: () => listTemplatesPaged(page, pageSize),
  });
  const defaultsQuery = useQuery({
    queryKey: ['templates', 'defaults'],
    queryFn: () => listDefaults(),
  });
  const rows: readonly TemplateItem[] = query.data?.items ?? [];

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['templates'] });
    void queryClient.invalidateQueries({ queryKey: ['templates', 'defaults'] });
  }

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  function openEdit(row: TemplateItem | null): void {
    setEditing(row);
    form.resetFields();
    form.setFieldsValue({
      title: row?.title ?? '',
      type: row?.type ?? ALL_TEMPLATE_TYPES[0],
      scope: row?.scope ?? TEMPLATE_SCOPE.PUBLIC,
      partitionKey: row?.partitionKey ?? TEMPLATE_PARTITION.GLOBAL,
      content: row?.content ?? '',
    });
    setOpen(true);
  }

  async function submit(): Promise<void> {
    try {
      const values: TemplateFormValues = await form.validateFields();
      if (editing === null) {
        await createTemplate({
          title: values.title,
          type: values.type,
          scope: values.scope as (typeof TEMPLATE_SCOPE)[keyof typeof TEMPLATE_SCOPE],
          partitionKey:
            values.partitionKey as (typeof TEMPLATE_PARTITION)[keyof typeof TEMPLATE_PARTITION],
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
          changeReason: '后台编辑',
          confirmToken: null,
        });
      }
      message.success('模板已保存');
      setOpen(false);
      invalidate();
    } catch (error: unknown) {
      reportError(error, '模板保存失败');
    }
  }

  async function doDelete(id: number): Promise<void> {
    try {
      await deleteTemplate(id);
      message.success('模板已删除');
      invalidate();
    } catch (error: unknown) {
      reportError(error, '删除失败');
    }
  }

  async function doAction(row: TemplateItem, action: string, reason?: string): Promise<void> {
    try {
      await templateAction(row.id, action, reason !== undefined ? { reason } : {});
      message.success(`已执行 ${action}`);
      invalidate();
    } catch (error: unknown) {
      reportError(error, `${action} 失败`);
    }
  }

  async function openLogs(id: number): Promise<void> {
    try {
      setChangeLogs(await listChangeLogs(id));
      setLogsOpen(true);
    } catch (error: unknown) {
      reportError(error, '读取变更历史失败');
    }
  }

  async function uploadAttachment(file: File): Promise<void> {
    if (attachmentTarget === null) return;
    try {
      const base64: string = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (): void => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = (): void => reject(new Error('读取文件失败'));
        reader.readAsDataURL(file);
      });
      await addAttachment(attachmentTarget.id, file.name, base64);
      message.success('附件已上传');
      invalidate();
    } catch (error: unknown) {
      reportError(error, '附件上传失败');
    }
  }

  async function openSignedUrl(): Promise<void> {
    if (attachmentTarget === null || attachmentId === null) return;
    try {
      const result = await getAttachmentUrl(attachmentTarget.id, attachmentId);
      if (result === null) {
        message.warning('附件不存在');
        return;
      }
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      reportError(error, '获取签名 URL 失败');
    }
  }

  const columns: ColumnsType<TemplateItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '类型', dataIndex: 'type', key: 'type' },
    { title: '标题', dataIndex: 'title', key: 'title' },
    {
      title: '域',
      dataIndex: 'scope',
      key: 'scope',
      render: (value: string) => (
        <Tag color={value === TEMPLATE_SCOPE.PUBLIC ? 'green' : 'blue'}>{value}</Tag>
      ),
    },
    { title: '状态', dataIndex: 'status', key: 'status' },
    { title: '移交', dataIndex: 'transferStatus', key: 'transferStatus' },
    { title: '版本', dataIndex: 'version', key: 'version', width: 70 },
    {
      title: '操作',
      key: 'actions',
      width: 380,
      render: (_v: unknown, row: TemplateItem) => (
        <Space size="small" wrap>
          <Button
            size="small"
            onClick={(): void => {
              void openLogs(row.id);
            }}
          >
            变更历史
          </Button>
          <Button
            size="small"
            onClick={(): void => {
              setAttachmentTarget(row);
              setAttachmentId(null);
            }}
          >
            附件
          </Button>
          {canWrite && (
            <Button size="small" onClick={(): void => openEdit(row)}>
              编辑
            </Button>
          )}
          {canWrite && (
            <Button
              size="small"
              onClick={(): void => {
                void doAction(row, row.status === 'DISABLED' ? 'enable' : 'disable', '后台操作');
              }}
            >
              {row.status === 'DISABLED' ? '启用' : '停用'}
            </Button>
          )}
          {canWrite && (
            <Button
              size="small"
              onClick={(): void => {
                void doAction(row, 'archive');
              }}
            >
              归档
            </Button>
          )}
          {isAdmin && (
            <Button
              size="small"
              onClick={(): void => {
                void doAction(row, 'set-default', '设为默认');
              }}
            >
              设默认
            </Button>
          )}
          {isAdmin && (
            <Button
              size="small"
              danger
              onClick={(): void => {
                void doAction(row, 'force-offline', '强制下线');
              }}
            >
              强制下线
            </Button>
          )}
          {canWrite && (
            <Popconfirm
              title="确认删除模板？"
              onConfirm={(): void => {
                void doDelete(row.id);
              }}
            >
              <Button size="small" danger>
                删除
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title="公共模板库"
        extra={
          canWrite ? (
            <Button type="primary" onClick={(): void => openEdit(null)}>
              新建模板
            </Button>
          ) : undefined
        }
      >
        <Paragraph type="secondary">
          默认兜底 {defaultsQuery.data?.length ?? 0} 条；A/S 对等写、SALES 只读；强制下线/设默认仅
          ADMIN。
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

      <Drawer title="变更历史" open={logsOpen} width={640} onClose={(): void => setLogsOpen(false)}>
        <Space direction="vertical" style={{ width: '100%' }}>
          {changeLogs.map((item: ChangeLogItem) => (
            <Card key={item.id} size="small" title={`${item.action} · ${item.createdAt}`}>
              <Paragraph>
                操作人 {item.operatorId} / {item.operatorRole}
              </Paragraph>
              <Paragraph type="secondary">{item.changeReason ?? '—'}</Paragraph>
              <pre style={{ margin: 0 }}>{JSON.stringify(item.afterSnapshot, null, 2)}</pre>
            </Card>
          ))}
        </Space>
      </Drawer>

      <Modal
        title="附件管理"
        open={attachmentTarget !== null}
        onOk={(): void => {
          void openSignedUrl();
        }}
        onCancel={(): void => setAttachmentTarget(null)}
        okText="获取签名 URL"
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <input
            type="file"
            onChange={(event): void => {
              const file: File | undefined = event.target.files?.[0];
              if (file !== undefined) void uploadAttachment(file);
            }}
          />
          <Space>
            <Text>附件 ID</Text>
            <InputNumber
              min={1}
              value={attachmentId}
              onChange={(value: number | null): void => setAttachmentId(value)}
            />
          </Space>
        </Space>
      </Modal>

      <Modal
        title={editing === null ? '新建模板' : '编辑模板'}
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
          <Form.Item label="域" name="scope">
            <Select
              options={[
                { label: TEMPLATE_SCOPE.PUBLIC, value: TEMPLATE_SCOPE.PUBLIC },
                { label: TEMPLATE_SCOPE.PRIVATE, value: TEMPLATE_SCOPE.PRIVATE },
              ]}
            />
          </Form.Item>
          <Form.Item label="分区" name="partitionKey">
            <Select
              options={[{ label: TEMPLATE_PARTITION.GLOBAL, value: TEMPLATE_PARTITION.GLOBAL }]}
            />
          </Form.Item>
          <Form.Item label="正文" name="content" rules={[{ required: true }]}>
            <Input.TextArea rows={4} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
