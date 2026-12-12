/**
 * B2 公共池：最近系统标签置顶、回流序号倒序；抢领与轨迹入口。
 * 刷新唯一入口 useWsEvent（事件驱动，零周期轮询）。
 */

import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Button, Card, Drawer, List, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  claimCustomer,
  getCustomer,
  getTrajectory,
  type CustomerDetail,
  type TrajectoryItem,
} from '../../api/customer';
import { listPoolItemsPaged, type PoolItem } from '../../api/pool';
import { BizError } from '../../api/client';
import { CustomerDetailDrawer } from '../../components/CustomerDetailDrawer';
import { useWsEvent } from '../../hooks/useWsEvent';

const { Paragraph, Text } = Typography;

/** 最近系统标签优先；同组内按回流序号倒序。后端已排序，此处显式保证展示口径。 */
function comparePool(a: PoolItem, b: PoolItem): number {
  const aTagged: boolean = a.latestSystemTagAt !== null;
  const bTagged: boolean = b.latestSystemTagAt !== null;
  if (aTagged && bTagged) {
    const byTime: number = String(b.latestSystemTagAt).localeCompare(String(a.latestSystemTagAt));
    return byTime !== 0 ? byTime : b.poolReturnSeq - a.poolReturnSeq;
  }
  if (aTagged) return -1;
  if (bTagged) return 1;
  return b.poolReturnSeq - a.poolReturnSeq;
}

export function PoolPage(): ReactElement {
  const queryClient = useQueryClient();
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [trajectory, setTrajectory] = useState<readonly TrajectoryItem[]>([]);
  const [trajectoryOpen, setTrajectoryOpen] = useState<boolean>(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['pool'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const query = useQuery({
    queryKey: ['pool', page, pageSize],
    queryFn: () => listPoolItemsPaged(page, pageSize),
  });
  const rows: readonly PoolItem[] = useMemo(
    () => [...(query.data?.items ?? [])].sort(comparePool),
    [query.data],
  );

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  async function doClaim(row: PoolItem): Promise<void> {
    try {
      /** PoolItem 不带 version（乐观锁字段），先取详情拿到当前 version 再抢领。 */
      const detail = await getCustomer(row.id);
      await claimCustomer(row.id, { version: detail.version });
      message.success('抢领成功');
      void queryClient.invalidateQueries({ queryKey: ['pool'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    } catch (error: unknown) {
      reportError(error, '抢领失败');
    }
  }

  /** 详情与客户资料页完全同源：同一个 CustomerDetailDrawer + 同一个 getCustomer。 */
  async function openDetail(id: number): Promise<void> {
    try {
      setDetail(await getCustomer(id));
      setDetailOpen(true);
    } catch (error: unknown) {
      reportError(error, '读取客户详情失败');
    }
  }

  async function openTrajectory(id: number): Promise<void> {
    try {
      setTrajectory(await getTrajectory(id));
      setTrajectoryOpen(true);
    } catch (error: unknown) {
      reportError(error, '读取轨迹失败');
    }
  }

  const columns: ColumnsType<PoolItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '姓名', dataIndex: 'name', key: 'name' },
    { title: '手机号（脱敏）', dataIndex: 'phoneMask', key: 'phoneMask' },
    {
      title: '池状态',
      dataIndex: 'poolStatus',
      key: 'poolStatus',
      render: (value: string) => <Tag color="orange">{value}</Tag>,
    },
    { title: '回流序号', dataIndex: 'poolReturnSeq', key: 'poolReturnSeq', width: 100 },
    {
      title: '最近系统标签',
      dataIndex: 'latestSystemTagContent',
      key: 'latestSystemTagContent',
      render: (value: string | null) => value ?? <Text type="secondary">—</Text>,
    },
    {
      title: '回流',
      dataIndex: 'returned',
      key: 'returned',
      render: (value: boolean) =>
        value ? <Tag color="blue">是</Tag> : <Text type="secondary">否</Text>,
    },
    {
      title: '操作',
      key: 'actions',
      width: 240,
      render: (_value: unknown, row: PoolItem) => (
        <Space size="small">
          <Button
            size="small"
            onClick={(): void => {
              void openDetail(row.id);
            }}
          >
            详情
          </Button>
          <Button
            size="small"
            type="primary"
            onClick={(): void => {
              void doClaim(row);
            }}
          >
            抢领
          </Button>
          <Button
            size="small"
            onClick={(): void => {
              void openTrajectory(row.id);
            }}
          >
            轨迹
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title="公共池">
        <Paragraph type="secondary">
          最近系统标签置顶、同组内回流序号倒序；列表只读脱敏号，刷新由 WS 事件驱动。
        </Paragraph>
        <Table<PoolItem>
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
      <CustomerDetailDrawer
        detail={detail}
        open={detailOpen}
        onClose={(): void => setDetailOpen(false)}
      />
      <Drawer
        title="客户轨迹"
        open={trajectoryOpen}
        width={520}
        onClose={(): void => setTrajectoryOpen(false)}
      >
        <List
          size="small"
          dataSource={[...trajectory]}
          renderItem={(item: TrajectoryItem) => (
            <List.Item>
              <Space direction="vertical" size={0}>
                <Text>{item.at}</Text>
                <Text strong>{item.action}</Text>
                <Text type="secondary">{JSON.stringify(item.detail)}</Text>
              </Space>
            </List.Item>
          )}
        />
      </Drawer>
    </Space>
  );
}
