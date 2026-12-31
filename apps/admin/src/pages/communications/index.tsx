/**
 * B2 沟通记录：通话 Tab（B3 接入前为只读占位）+ 跟进 Tab + 待补录视图。
 * 跟进表单强校验常量全部取自 shared tag.enum.ts（小结≥10、意向必填、标签1~5）。
 * 刷新唯一入口 useWsEvent（零周期轮询）。
 */

import { useCallback, useMemo, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  DatePicker,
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
  ROLE,
  VALUE_TYPE,
  type Intention,
} from '@keimai/shared';
import { listCalls, listCallStats, type CallListQuery, type CallSessionItem } from '../../api/calls';
import { createFollowUp, listFollowUpsPaged, type FollowUpItem } from '../../api/followup';
import { listDictionary, type TagAttachment, type TagDictionaryItem } from '../../api/tag';
import { listUsers } from '../../api/users';
import { BizError } from '../../api/client';
import { CallNoteEditor } from '../../components/CallNoteEditor';
import { RecordingPlayerButton } from '../../components/RecordingPlayerButton';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';
import {
  salesFilterOptions,
  timeRangeOf,
  TIME_RANGE_OPTIONS,
  type TimeRangePreset,
} from './callFilters';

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

const buildCallColumns = (onNoteSaved: () => void): ColumnsType<CallSessionItem> => [
  { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
  {
    title: '业务员',
    dataIndex: 'salesId',
    key: 'salesId',
    width: 150,
    render: (value: number, row: CallSessionItem) =>
      row.salesName ? `${row.salesName}（#${value}）` : `#${value}`,
  },
  { title: '客户 ID', dataIndex: 'customerId', key: 'customerId', width: 90 },
  {
    title: '拨打时间',
    dataIndex: 'dialAt',
    key: 'dialAt',
    width: 180,
    render: (value: string) => (value ? new Date(value).toLocaleString('zh-CN') : '—'),
  },
  {
    title: '号码',
    dataIndex: 'dialedPhoneMask',
    key: 'dialedPhoneMask',
    width: 130,
    render: (value: string | null) => value ?? <Text type="secondary">历史未留存</Text>,
  },
  {
    title: '时长',
    dataIndex: 'durationSec',
    key: 'durationSec',
    width: 80,
    render: (value: number) => `${value}s`,
  },
  {
    title: '判定',
    key: 'judge',
    width: 140,
    render: (_value: unknown, row: CallSessionItem) => (
      <Space size={2}>
        <Tag color={row.isValid === 1 ? 'green' : 'red'}>{row.isValid === 1 ? '有效' : '无效'}</Tag>
        <Tag color={row.isCountedPerformance === 1 ? 'blue' : 'default'}>
          {row.isCountedPerformance === 1 ? '计入绩效' : '不计绩效'}
        </Tag>
      </Space>
    ),
  },
  {
    title: '录音',
    key: 'recording',
    width: 100,
    render: (_value: unknown, row: CallSessionItem) =>
      row.hasRecording ? (
        <RecordingPlayerButton recordingUrl={row.recordingUrl} title={`通话录音 #${row.id}`} />
      ) : (
        <Text type="secondary">—</Text>
      ),
  },
  {
    title: '通话备注',
    dataIndex: 'note',
    key: 'note',
    render: (value: string | null, row: CallSessionItem) =>
      value ? (
        <Space direction="vertical" size={0}>
          <Text>{value}</Text>
          <Text type="secondary">
            更新人 {row.noteUpdatedBy ?? '—'} · {row.noteUpdatedAt ? new Date(row.noteUpdatedAt).toLocaleString('zh-CN') : '—'}
          </Text>
        </Space>
      ) : (
        <Text type="secondary">—</Text>
      ),
  },
  {
    title: '操作',
    key: 'actions',
    width: 110,
    render: (_value: unknown, row: CallSessionItem) => (
      <CallNoteEditor callSessionId={row.id} note={row.note} onSaved={onNoteSaved} />
    ),
  },
];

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
  const role = useAuthStore((state) => state.role);
  const currentUserId = useAuthStore((state) => state.user?.id ?? null);
  const [form] = Form.useForm<FollowUpFormValues>();
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [supplementMode, setSupplementMode] = useState<boolean>(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [timeRange, setTimeRange] = useState<TimeRangePreset | undefined>(undefined);
  const [salesId, setSalesId] = useState<number | undefined>(undefined);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    void queryClient.invalidateQueries({ queryKey: ['calls'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  /** CH-54：时间范围 + 业务员筛选，列表与统计共用同一条件。 */
  const callFilter = useMemo<CallListQuery>(() => {
    const range = timeRangeOf(timeRange);
    return {
      ...(salesId !== undefined ? { salesId } : {}),
      ...(range ?? {}),
    };
  }, [timeRange, salesId]);

  const callColumns = useMemo(
    () =>
      buildCallColumns(() => {
        void queryClient.invalidateQueries({ queryKey: ['calls'] });
      }),
    [queryClient],
  );

  const callsQuery = useQuery({
    queryKey: ['calls', callFilter],
    queryFn: () => listCalls(callFilter),
  });
  const statsQuery = useQuery({
    queryKey: ['calls', 'stats', callFilter],
    queryFn: () => listCallStats(callFilter),
  });
  const usersQuery = useQuery({
    queryKey: ['users-options'],
    queryFn: () => listUsers({ page: 1, pageSize: 200, status: 1 }),
    enabled: role === ROLE.ADMIN || role === ROLE.SUPERVISOR,
  });
  const salesOptions = useMemo(
    () => salesFilterOptions(usersQuery.data?.items ?? [], role, currentUserId),
    [usersQuery.data, role, currentUserId],
  );
  const stats = statsQuery.data ?? { total: 0, valid: 0, invalid: 0 };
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
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Space wrap>
                  <Select<TimeRangePreset>
                    allowClear
                    placeholder="时间范围（全部）"
                    style={{ width: 160 }}
                    value={timeRange}
                    options={[...TIME_RANGE_OPTIONS]}
                    onChange={(value): void => setTimeRange(value)}
                  />
                  <Select<number>
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="业务员姓名（全部）"
                    style={{ width: 200 }}
                    value={salesId}
                    disabled={salesOptions.length === 0}
                    loading={usersQuery.isLoading}
                    options={[...salesOptions]}
                    onChange={(value): void => setSalesId(value)}
                  />
                  {(timeRange !== undefined || salesId !== undefined) && (
                    <Button
                      onClick={(): void => {
                        setTimeRange(undefined);
                        setSalesId(undefined);
                      }}
                    >
                      清空筛选
                    </Button>
                  )}
                </Space>
                <Table<CallSessionItem>
                  rowKey="id"
                  columns={callColumns}
                  dataSource={[...(callsQuery.data ?? [])]}
                  loading={callsQuery.isLoading}
                  pagination={{ pageSize: 20, showSizeChanger: false }}
                  size="small"
                />
                <Text strong>
                  总共 {stats.total} 通电话，有效沟通 {stats.valid} 通，无效沟通 {stats.invalid} 通
                </Text>
              </Space>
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
