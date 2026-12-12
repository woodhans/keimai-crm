/**
 * B2 沟通记录：通话 Tab（B3 接入前为只读占位）+ 跟进 Tab + 待补录视图。
 * 跟进表单强校验常量全部取自 shared tag.enum.ts（小结≥10、意向必填、标签1~5）。
 * 刷新唯一入口 useWsEvent（零周期轮询）。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FOLLOW_UP_BIZ_TAG_MAX_COUNT,
  FOLLOW_UP_BIZ_TAG_MIN_COUNT,
  FOLLOW_UP_SUMMARY_MIN_LENGTH,
  INTENTION,
  VALUE_TYPE,
  type Intention,
} from '@keimai/shared';
import { createFollowUp, listFollowUpsPaged, type FollowUpItem } from '../../api/followup';
import { listDictionary, type TagAttachment, type TagDictionaryItem } from '../../api/tag';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';

const { Paragraph, Text } = Typography;

interface FollowUpFormValues {
  customerId: number;
  callSessionId: number;
  summary: string;
  intention: Intention;
  tagIds: number[];
  nextFollowAt?: Date | null;
  isSupplemented: boolean;
}

const followUpColumns: ColumnsType<FollowUpItem> = [
  { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
  { title: '客户 ID', dataIndex: 'customerId', key: 'customerId', width: 100 },
  { title: '会话 ID', dataIndex: 'callSessionId', key: 'callSessionId', width: 100 },
  { title: '小结', dataIndex: 'summary', key: 'summary' },
  {
    title: '意向',
    dataIndex: 'intention',
    key: 'intention',
    render: (value: Intention) => (
      <Tag color={value === INTENTION.HIGH ? 'green' : 'blue'}>{value}</Tag>
    ),
  },
  { title: '标签数', dataIndex: 'bizTagCount', key: 'bizTagCount', width: 90 },
  {
    title: '补录',
    dataIndex: 'isSupplemented',
    key: 'isSupplemented',
    render: (value: number) =>
      value === 1 ? <Tag color="orange">已补录</Tag> : <Text type="secondary">待补录</Text>,
  },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
];

export function CommunicationsPage(): ReactElement {
  const queryClient = useQueryClient();
  const [form] = Form.useForm<FollowUpFormValues>();
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [supplementMode, setSupplementMode] = useState<boolean>(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const followUpsQuery = useQuery({
    queryKey: ['follow-ups', page, pageSize],
    queryFn: () => listFollowUpsPaged({}, page, pageSize),
  });
  const dictQuery = useQuery({ queryKey: ['tags', 'dictionary'], queryFn: () => listDictionary() });
  const all: readonly FollowUpItem[] = followUpsQuery.data?.items ?? [];
  const pending: readonly FollowUpItem[] = all.filter((item) => item.isSupplemented === 0);
  const dictionary: readonly TagDictionaryItem[] = dictQuery.data ?? [];

  function openCreate(supplement: boolean): void {
    setSupplementMode(supplement);
    form.resetFields();
    form.setFieldsValue({
      intention: INTENTION.NONE,
      tagIds: [],
      isSupplemented: supplement,
    });
    setFormOpen(true);
  }

  async function submit(): Promise<void> {
    try {
      const values: FollowUpFormValues = await form.validateFields();
      const attachments: TagAttachment[] = values.tagIds.map((tagId: number) => ({ tagId }));
      await createFollowUp({
        customerId: values.customerId,
        callSessionId: values.callSessionId,
        summary: values.summary,
        intention: values.intention,
        tags: attachments,
        ...(values.nextFollowAt !== undefined && values.nextFollowAt !== null
          ? { nextFollowAt: values.nextFollowAt.toISOString() }
          : {}),
        isSupplemented: values.isSupplemented,
      });
      message.success(supplementMode ? '补录成功' : '跟进已登记');
      setFormOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '跟进登记失败');
    }
  }

  const table = (rows: readonly FollowUpItem[]): ReactElement => (
    <Table<FollowUpItem>
      rowKey="id"
      columns={followUpColumns}
      dataSource={[...rows]}
      loading={followUpsQuery.isLoading}
      pagination={tablePagination({
            page,
            pageSize,
            total: followUpsQuery.data?.total ?? 0,
            onPageChange: setPage,
            onPageSizeChange: setPageSize,
          })}
      size="small"
    />
  );

  return (
    <Card title="沟通记录">
      <Tabs
        items={[
          {
            key: 'calls',
            label: '通话',
            children: (
              <Empty description="通话明细 REST 由 B3 批次（MG1 上半）接入；本页不做任何周期拉取。" />
            ),
          },
          {
            key: 'followups',
            label: '跟进',
            children: (
              <Space direction="vertical" style={{ width: '100%' }}>
                <Button type="primary" onClick={(): void => openCreate(false)}>
                  登记跟进
                </Button>
                {table(all)}
              </Space>
            ),
          },
          {
            key: 'pending',
            label: `待补录（${pending.length}）`,
            children: (
              <Space direction="vertical" style={{ width: '100%' }}>
                <Paragraph type="secondary">待补录视图：is_supplemented=0 的跟进记录。</Paragraph>
                <Button type="primary" onClick={(): void => openCreate(true)}>
                  补录跟进
                </Button>
                {table(pending)}
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title={supplementMode ? '补录跟进' : '登记跟进'}
        open={formOpen}
        onOk={(): void => {
          void submit();
        }}
        onCancel={(): void => setFormOpen(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label="客户 ID"
            name="customerId"
            rules={[{ required: true, message: '请输入客户 ID' }]}
          >
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="通话会话 ID"
            name="callSessionId"
            rules={[{ required: true, message: '请输入会话 ID' }]}
          >
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label={`小结（≥${FOLLOW_UP_SUMMARY_MIN_LENGTH} 字）`}
            name="summary"
            rules={[
              { required: true, message: '请输入小结' },
              {
                min: FOLLOW_UP_SUMMARY_MIN_LENGTH,
                message: `小结至少 ${FOLLOW_UP_SUMMARY_MIN_LENGTH} 字`,
              },
              { max: 2048, message: '小结最多 2048 字' },
            ]}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item
            label="意向"
            name="intention"
            rules={[{ required: true, message: '请选择意向' }]}
          >
            <Select options={Object.values(INTENTION).map((value) => ({ label: value, value }))} />
          </Form.Item>
          <Form.Item
            label={`业务标签（${FOLLOW_UP_BIZ_TAG_MIN_COUNT}~${FOLLOW_UP_BIZ_TAG_MAX_COUNT} 个）`}
            name="tagIds"
            rules={[
              {
                validator: (_rule: unknown, value: number[] | undefined) =>
                  value !== undefined &&
                  value.length >= FOLLOW_UP_BIZ_TAG_MIN_COUNT &&
                  value.length <= FOLLOW_UP_BIZ_TAG_MAX_COUNT
                    ? Promise.resolve()
                    : Promise.reject(
                        new Error(
                          `请选择 ${FOLLOW_UP_BIZ_TAG_MIN_COUNT}~${FOLLOW_UP_BIZ_TAG_MAX_COUNT} 个标签`,
                        ),
                      ),
              },
            ]}
          >
            <Select
              mode="multiple"
              placeholder="选择 1~5 个业务标签"
              options={dictionary
                .filter(
                  (item) =>
                    item.valueType === VALUE_TYPE.NONE || item.valueType === VALUE_TYPE.TEXT,
                )
                .map((item) => ({ label: item.tagName, value: item.id }))}
            />
          </Form.Item>
          <Form.Item label="下次跟进时间（ISO 8601，可选）" name="nextFollowAt">
            <DatePicker showTime style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
