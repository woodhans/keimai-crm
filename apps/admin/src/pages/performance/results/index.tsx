/**
 * B6 结算单：版本链、重算快照对比、二次确认（confirm / pay / new-version）。仅 ADMIN 可操作。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SETTLE_STATUS } from '@keimai/shared';
import {
  confirmResult,
  listResultsPaged,
  newResultVersion,
  payResult,
  type PerformanceResultItem,
} from '../../../api/performance';
import { BizError } from '../../../api/client';
import { useWsEvent } from '../../../hooks/useWsEvent';

const { Paragraph, Text } = Typography;

interface ActionDialog {
  readonly action: 'pay' | 'new-version';
  readonly row: PerformanceResultItem;
}

export function PerformanceResultsPage(): ReactElement {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<ActionDialog | null>(null);
  const [inputValue, setInputValue] = useState<string>('');

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['perf-results'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const query = useQuery({
    queryKey: ['perf-results', page, pageSize],
    queryFn: () => listResultsPaged({ page, pageSize }),
  });
  const rows: readonly PerformanceResultItem[] = query.data?.items ?? [];

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['perf-results'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  async function doConfirm(id: number): Promise<void> {
    try {
      await confirmResult(id);
      message.success('结算单已确认');
      invalidate();
    } catch (error: unknown) {
      reportError(error, '确认失败');
    }
  }

  async function doDialogAction(): Promise<void> {
    if (dialog === null || inputValue.trim().length === 0) {
      message.warning(dialog?.action === 'pay' ? '请填写凭证号' : '请填写变更原因');
      return;
    }
    try {
      if (dialog.action === 'pay') await payResult(dialog.row.id, inputValue.trim());
      else await newResultVersion(dialog.row.id, inputValue.trim());
      message.success(dialog.action === 'pay' ? '已标记支付' : '新版本已生成');
      setDialog(null);
      invalidate();
    } catch (error: unknown) {
      reportError(error, '操作失败');
    }
  }

  const columns: ColumnsType<PerformanceResultItem> = [
    { title: '月份', dataIndex: 'month', key: 'month' },
    { title: '业务员 ID', dataIndex: 'salesId', key: 'salesId' },
    {
      title: '版本链',
      key: 'version',
      render: (_v: unknown, row: PerformanceResultItem) => (
        <Space>
          <Text strong>v{row.version}</Text>
          {row.isCurrent === 1 && <Tag color="blue">当前版本</Tag>}
        </Space>
      ),
    },
    { title: '有效通话', dataIndex: 'validCalls', key: 'validCalls' },
    { title: '月目标', dataIndex: 'monthlyTarget', key: 'monthlyTarget' },
    { title: '完成率', dataIndex: 'completionRate', key: 'completionRate' },
    { title: '应付', dataIndex: 'payableAmount', key: 'payableAmount' },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (value: string) => (
        <Tag color={value === SETTLE_STATUS.PAID ? 'green' : 'orange'}>{value}</Tag>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 260,
      render: (_v: unknown, row: PerformanceResultItem) => (
        <Space size="small">
          <Popconfirm
            title="确认该结算单？"
            description="确认后进入支付环节，操作不可撤销。"
            onConfirm={(): void => {
              void doConfirm(row.id);
            }}
          >
            <Button size="small" disabled={row.status !== SETTLE_STATUS.DRAFT}>
              确认
            </Button>
          </Popconfirm>
          <Button
            size="small"
            disabled={row.status !== SETTLE_STATUS.CONFIRMED}
            onClick={(): void => {
              setDialog({ action: 'pay', row });
              setInputValue('');
            }}
          >
            支付
          </Button>
          <Button
            size="small"
            onClick={(): void => {
              setDialog({ action: 'new-version', row });
              setInputValue('');
            }}
          >
            新版本
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title="结算单（版本链 / 快照对比 / 二次确认）">
        <Paragraph type="secondary">
          确认 / 支付 / 新版本均为 ADMIN 独享，且需二次确认；S/B 无写入口。
        </Paragraph>
        <Table<PerformanceResultItem>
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
          expandable={{
            expandedRowRender: (row: PerformanceResultItem) => (
              <Space direction="vertical" size={0}>
                <Text strong>规则快照</Text>
                <pre style={{ margin: 0 }}>{JSON.stringify(row.ruleSnapshot, null, 2)}</pre>
                <Text strong>重算明细</Text>
                <pre style={{ margin: 0 }}>{JSON.stringify(row.calcDetail, null, 2)}</pre>
              </Space>
            ),
          }}
        />
      </Card>

      <Modal
        title={dialog?.action === 'pay' ? '支付确认（二次确认）' : '生成新版本（二次确认）'}
        open={dialog !== null}
        onOk={(): void => {
          void doDialogAction();
        }}
        onCancel={(): void => setDialog(null)}
      >
        <Paragraph>
          {dialog?.action === 'pay' ? '凭证号' : '变更原因'}（必填）：结算单 #{dialog?.row.id ?? 0}{' '}
          v{dialog?.row.version ?? 0}
        </Paragraph>
        <Input
          value={inputValue}
          onChange={(event): void => setInputValue(event.target.value)}
          placeholder={dialog?.action === 'pay' ? '如 VOUCHER-2026-001' : '请说明重算/新版本原因'}
        />
      </Modal>
    </Space>
  );
}
