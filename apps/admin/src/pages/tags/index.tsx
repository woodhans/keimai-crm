/**
 * B2 标签字典管理。系统标签为**只读区**：本页只提供 GET，无编辑/删除入口，
 * 与后端 42204 SYSTEM_TAG_IMMUTABLE 对齐；字典 CRUD 仅 ADMIN。
 */

import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, localTablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE, VALUE_TYPE, roleAllows, type ValueType } from '@keimai/shared';
import {
  attachBizTags,
  createDictionary,
  deleteDictionary,
  listCustomerTags,
  listDictionary,
  listSystemTags,
  removeBizTag,
  updateDictionary,
  type BizTagItem,
  type TagAttachment,
  type TagDictionaryItem,
} from '../../api/tag';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';

const { Paragraph, Text } = Typography;

interface DictFormValues {
  tagName: string;
  category?: string;
  valueType: ValueType;
  valueRequired: number;
}

export function TagsPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const canWrite: boolean = role !== null && roleAllows(role, ROLE.ADMIN);
  const queryClient = useQueryClient();
  const [form] = Form.useForm<DictFormValues>();
  const [editing, setEditing] = useState<TagDictionaryItem | null>(null);
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<readonly number[]>([]);
  const [values, setValues] = useState<Readonly<Record<number, string>>>({});
  const [dictPage, setDictPage] = useState<number>(1);
  const [dictPageSize, setDictPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['tags'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const dictQuery = useQuery({ queryKey: ['tags', 'dictionary'], queryFn: () => listDictionary() });
  const dictionary: readonly TagDictionaryItem[] = dictQuery.data ?? [];

  const systemQuery = useQuery({
    queryKey: ['tags', 'system', customerId],
    queryFn: () => listSystemTags(customerId ?? 0),
    enabled: customerId !== null,
  });
  const customerTagsQuery = useQuery({
    queryKey: ['tags', 'customer', customerId],
    queryFn: () => listCustomerTags(customerId ?? 0),
    enabled: customerId !== null,
  });

  const dictById: ReadonlyMap<number, TagDictionaryItem> = useMemo(
    () => new Map(dictionary.map((item) => [item.id, item])),
    [dictionary],
  );

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  function openCreate(): void {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ valueType: VALUE_TYPE.NONE, valueRequired: 0 });
    setFormOpen(true);
  }

  function openEdit(row: TagDictionaryItem): void {
    setEditing(row);
    form.setFieldsValue({
      tagName: row.tagName,
      category: row.category ?? '',
      valueType: row.valueType,
      valueRequired: row.valueRequired,
    });
    setFormOpen(true);
  }

  async function submitForm(): Promise<void> {
    try {
      const valuesInput: DictFormValues = await form.validateFields();
      if (editing === null) {
        await createDictionary({
          tagName: valuesInput.tagName,
          ...(valuesInput.category !== undefined && valuesInput.category.length > 0
            ? { category: valuesInput.category }
            : {}),
          valueType: valuesInput.valueType,
          valueRequired: valuesInput.valueRequired,
        });
      } else {
        await updateDictionary(editing.id, { tagName: valuesInput.tagName });
      }
      message.success(editing === null ? '标签已创建' : '标签已更新');
      setFormOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    } catch (error: unknown) {
      reportError(error, '标签保存失败');
    }
  }

  async function doDelete(row: TagDictionaryItem): Promise<void> {
    try {
      await deleteDictionary(row.id, '后台字典删除');
      message.success('标签已删除');
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    } catch (error: unknown) {
      reportError(error, '标签删除失败');
    }
  }

  async function doAttach(): Promise<void> {
    if (selectedTagIds.length < 1 || selectedTagIds.length > 5 || customerId === null) {
      message.warning('请选择 1~5 个业务标签');
      return;
    }
    const attachments: TagAttachment[] = selectedTagIds.map((tagId: number) => ({
      tagId,
      value: values[tagId] ?? null,
    }));
    try {
      await attachBizTags(customerId, attachments);
      message.success('业务标签已打');
      setSelectedTagIds([]);
      setValues({});
      void queryClient.invalidateQueries({ queryKey: ['tags', 'customer', customerId] });
    } catch (error: unknown) {
      reportError(error, '打标签失败');
    }
  }

  async function doRemove(row: BizTagItem): Promise<void> {
    if (customerId === null) return;
    try {
      await removeBizTag(customerId, row.id, '后台移除');
      message.success('业务标签已移除');
      void queryClient.invalidateQueries({ queryKey: ['tags', 'customer', customerId] });
    } catch (error: unknown) {
      reportError(error, '移除标签失败');
    }
  }

  const columns: ColumnsType<TagDictionaryItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '标签名', dataIndex: 'tagName', key: 'tagName' },
    {
      title: '分类',
      dataIndex: 'category',
      key: 'category',
      render: (v: string | null) => v ?? '—',
    },
    {
      title: '值类型',
      dataIndex: 'valueType',
      key: 'valueType',
      render: (v: ValueType) => <Tag color={v === VALUE_TYPE.TEXT ? 'blue' : 'default'}>{v}</Tag>,
    },
    { title: '使用次数', dataIndex: 'useCount', key: 'useCount', width: 100 },
    {
      title: '操作',
      key: 'actions',
      width: 160,
      render: (_value: unknown, row: TagDictionaryItem) =>
        canWrite ? (
          <Space size="small">
            <Button size="small" onClick={(): void => openEdit(row)}>
              编辑
            </Button>
            <Button
              size="small"
              danger
              onClick={(): void => {
                void doDelete(row);
              }}
            >
              删除
            </Button>
          </Space>
        ) : (
          <Text type="secondary">只读</Text>
        ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title="标签字典"
        extra={
          canWrite ? (
            <Button type="primary" onClick={openCreate}>
              新建标签
            </Button>
          ) : undefined
        }
      >
        <Paragraph type="secondary">
          字典 CRUD 仅 ADMIN；系统标签为只读区，不提供任何编辑/删除入口。
        </Paragraph>
        <Table<TagDictionaryItem>
          rowKey="id"
          columns={columns}
          dataSource={[...dictionary]}
          loading={dictQuery.isLoading}
          pagination={localTablePagination(
            dictPage,
            dictPageSize,
            dictionary.length,
            setDictPage,
            setDictPageSize,
          )}
          size="small"
        />
      </Card>

      <Card title="系统标签（只读）">
        <Space style={{ marginBottom: 12 }}>
          <Text>客户 ID</Text>
          <InputNumber
            min={1}
            value={customerId}
            onChange={(value: number | null): void => setCustomerId(value)}
          />
        </Space>
        <Alert
          type="info"
          showIcon
          message="系统标签由回流状态机写入，前端与后端均不可编辑/删除（42204）。"
        />
        <Table
          rowKey="id"
          columns={[
            { title: '标签码', dataIndex: 'tagCode', key: 'tagCode' },
            { title: '内容', dataIndex: 'content', key: 'content' },
            {
              title: '原因码',
              dataIndex: 'reasonCode',
              key: 'reasonCode',
              render: (v: string | null) => v ?? '—',
            },
          ]}
          dataSource={[...(systemQuery.data ?? [])]}
          loading={systemQuery.isLoading}
          pagination={false}
          size="small"
        />
      </Card>

      <Card title="客户业务标签（1~5 个，带值）">
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space wrap>
            <Select
              mode="multiple"
              allowClear
              style={{ width: 360 }}
              placeholder="选择 1~5 个业务标签"
              value={[...selectedTagIds]}
              onChange={(next: number[]): void => setSelectedTagIds(next)}
              options={dictionary.map((item) => ({ label: item.tagName, value: item.id }))}
            />
            <Button
              type="primary"
              onClick={(): void => {
                void doAttach();
              }}
            >
              打标签
            </Button>
          </Space>
          {selectedTagIds.map((tagId: number) =>
            dictById.get(tagId)?.valueType === VALUE_TYPE.TEXT ? (
              <Space key={tagId}>
                <Text>{dictById.get(tagId)?.tagName} 值</Text>
                <Input
                  value={values[tagId] ?? ''}
                  onChange={(event): void => setValues({ ...values, [tagId]: event.target.value })}
                />
              </Space>
            ) : null,
          )}
          <Table
            rowKey="id"
            columns={[
              { title: '实例 ID', dataIndex: 'id', key: 'id' },
              { title: '标签 ID', dataIndex: 'tagId', key: 'tagId' },
              {
                title: '值',
                dataIndex: 'tagValue',
                key: 'tagValue',
                render: (v: string | null) => v ?? '—',
              },
              { title: '状态', dataIndex: 'status', key: 'status' },
              {
                title: '操作',
                key: 'actions',
                render: (_v: unknown, row: BizTagItem) =>
                  canWrite ? (
                    <Button
                      size="small"
                      danger
                      onClick={(): void => {
                        void doRemove(row);
                      }}
                    >
                      移除
                    </Button>
                  ) : (
                    <Text type="secondary">只读</Text>
                  ),
              },
            ]}
            dataSource={[...(customerTagsQuery.data?.biz ?? [])]}
            pagination={false}
            size="small"
          />
        </Space>
      </Card>

      <Modal
        title={editing === null ? '新建标签' : '编辑标签'}
        open={formOpen}
        onOk={(): void => {
          void submitForm();
        }}
        onCancel={(): void => setFormOpen(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label="标签名"
            name="tagName"
            rules={[{ required: true, message: '请输入标签名' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item label="分类" name="category">
            <Input />
          </Form.Item>
          <Form.Item label="值类型" name="valueType">
            <Select
              options={[
                { label: VALUE_TYPE.NONE, value: VALUE_TYPE.NONE },
                { label: VALUE_TYPE.TEXT, value: VALUE_TYPE.TEXT },
              ]}
            />
          </Form.Item>
          <Form.Item label="值必填（0/1）" name="valueRequired">
            <InputNumber min={0} max={1} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
