/**
 * B6 绩效规则：GLOBAL + USER 级目标；月中改次月生效提示；ADMIN 可写、S/B 只读。
 * valid_seconds 由后端三重只读保护，本页不展示也不提交该字段。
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
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, localTablePagination } from '../../../utils/pagination';
import dayjs from 'dayjs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE, RULE_SCOPE, roleAllows } from '@keimai/shared';
import { listRules, putRule, type PerformanceRuleItem } from '../../../api/performance';
import { BizError } from '../../../api/client';
import { useWsEvent } from '../../../hooks/useWsEvent';
import { useAuthStore } from '../../../stores/auth';

const { Paragraph, Text } = Typography;

interface RuleFormValues {
  month: string;
  scopeType: 'GLOBAL' | 'USER';
  scopeId: number;
  salaryAmount: string;
  dailyTarget: number | null;
  monthlyTarget: number | null;
  changeReason: string;
  immediateRecalc: boolean;
}

export function PerformanceRulesPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const canWrite: boolean = role !== null && roleAllows(role, ROLE.ADMIN);
  const queryClient = useQueryClient();
  const [form] = Form.useForm<RuleFormValues>();
  const [editing, setEditing] = useState<PerformanceRuleItem | null>(null);
  const [open, setOpen] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const midMonth: boolean = dayjs().date() > 15;

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['perf-rules'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const query = useQuery({ queryKey: ['perf-rules'], queryFn: () => listRules() });
  const rows: readonly PerformanceRuleItem[] = query.data ?? [];

  function openEdit(row: PerformanceRuleItem | null): void {
    setEditing(row);
    form.resetFields();
    form.setFieldsValue({
      month: row?.month ?? dayjs().format('YYYY-MM'),
      scopeType: row?.scopeType === RULE_SCOPE.USER ? RULE_SCOPE.USER : RULE_SCOPE.GLOBAL,
      scopeId: row?.scopeId ?? 0,
      salaryAmount: row?.salaryAmount ?? '0.00',
      dailyTarget: row?.dailyTarget ?? null,
      monthlyTarget: row?.monthlyTarget ?? null,
      changeReason: '',
      immediateRecalc: false,
    });
    setOpen(true);
  }

  async function submit(): Promise<void> {
    try {
      const values: RuleFormValues = await form.validateFields();
      await putRule({
        month: values.month,
        scopeType: values.scopeType,
        scopeId: values.scopeId,
        salaryAmount: values.salaryAmount,
        dailyTarget: values.dailyTarget,
        monthlyTarget: values.monthlyTarget,
        changeReason: values.changeReason,
        immediateRecalc: values.immediateRecalc,
      });
      message.success(midMonth ? '规则已保存，按约定次月生效' : '规则已保存');
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['perf-rules'] });
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '规则保存失败');
    }
  }

  const columns: ColumnsType<PerformanceRuleItem> = [
    { title: '月份', dataIndex: 'month', key: 'month' },
    {
      title: '作用域',
      dataIndex: 'scopeType',
      key: 'scopeType',
      render: (value: string) => (
        <Tag color={value === RULE_SCOPE.USER ? 'blue' : 'green'}>{value}</Tag>
      ),
    },
    { title: 'scopeId', dataIndex: 'scopeId', key: 'scopeId' },
    { title: '薪资', dataIndex: 'salaryAmount', key: 'salaryAmount' },
    {
      title: '日目标',
      dataIndex: 'dailyTarget',
      key: 'dailyTarget',
      render: (v: number | null) => v ?? '—',
    },
    {
      title: '月目标',
      dataIndex: 'monthlyTarget',
      key: 'monthlyTarget',
      render: (v: number | null) => v ?? '—',
    },
    { title: '生效日', dataIndex: 'effectiveFrom', key: 'effectiveFrom' },
    { title: '版本', dataIndex: 'version', key: 'version', width: 80 },
    {
      title: '操作',
      key: 'actions',
      render: (_v: unknown, row: PerformanceRuleItem) =>
        canWrite ? (
          <Button size="small" onClick={(): void => openEdit(row)}>
            编辑
          </Button>
        ) : (
          <Text type="secondary">只读</Text>
        ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title="绩效规则（GLOBAL + USER 级目标）"
        extra={
          canWrite ? (
            <Button type="primary" onClick={(): void => openEdit(null)}>
              新增/更新规则
            </Button>
          ) : undefined
        }
      >
        {midMonth && (
          <Alert
            type="warning"
            showIcon
            message="当前已过月中：规则变更按约定次月生效，不影响本月已确认/已结算记录。"
          />
        )}
        <Paragraph type="secondary">
          valid_seconds 由服务端固化，前端不展示、不提交；S/B 角色只读。
        </Paragraph>
        <Table<PerformanceRuleItem>
          rowKey="id"
          columns={columns}
          dataSource={[...rows]}
          loading={query.isLoading}
          pagination={localTablePagination(page, pageSize, rows.length, setPage, setPageSize)}
          size="small"
        />
      </Card>

      <Modal
        title={editing === null ? '新增绩效规则' : `编辑绩效规则 · ${editing.month}`}
        open={open}
        onOk={(): void => {
          void submit();
        }}
        onCancel={(): void => setOpen(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item label="月份（YYYY-MM）" name="month" rules={[{ required: true }]}>
            <Input placeholder="2026-11" />
          </Form.Item>
          <Form.Item label="作用域" name="scopeType" rules={[{ required: true }]}>
            <Select
              options={[
                { label: RULE_SCOPE.GLOBAL, value: RULE_SCOPE.GLOBAL },
                { label: RULE_SCOPE.USER, value: RULE_SCOPE.USER },
              ]}
            />
          </Form.Item>
          <Form.Item label="scopeId（GLOBAL 填 0）" name="scopeId" rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="薪资（字符串金额）" name="salaryAmount" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="日目标（可空）" name="dailyTarget">
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="月目标（可空）" name="monthlyTarget">
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="变更原因" name="changeReason">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item label="立即重算" name="immediateRecalc" valuePropName="checked">
            <input type="checkbox" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
