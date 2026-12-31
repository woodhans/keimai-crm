/**
 * B2 公共池：最近系统标签置顶、回流序号倒序；抢领与轨迹入口。
 * 刷新唯一入口 useWsEvent（事件驱动，零周期轮询）。
 */

import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Card, Drawer, Input, List, Select, Space, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  claimCustomer,
  listIndustries,
  getCustomer,
  getTrajectory,
  updateCustomerStatus,
  type CustomerDetail,
  type TrajectoryItem,
} from '../../api/customer';
import { listPoolItemsPaged, type PoolItem } from '../../api/pool';
import { BizError } from '../../api/client';
import { CustomerDetailDrawer, STATUS_META } from '../../components/CustomerDetailDrawer';
import { CustomerStatusContextMenu, type StatusMenuTarget } from '../../components/CustomerStatusContextMenu';
import { useWsEvent } from '../../hooks/useWsEvent';
import {
  clearPoolViewState,
  poolPhoneLines,
  readPoolViewState,
  savePoolViewState,
} from './poolState';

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
  /** CH-57：恢复上次筛选条件与页码（离开页面再回来无须重新筛选）。 */
  const initialView = useMemo(() => readPoolViewState(DEFAULT_PAGE_SIZE), []);
  const [page, setPage] = useState(initialView.page);
  const [pageSize, setPageSize] = useState<number>(initialView.pageSize);
  const [nameFilter, setNameFilter] = useState<string>(initialView.nameFilter);
  const [addressFilter, setAddressFilter] = useState<string>(initialView.addressFilter);
  const [industryFilter, setIndustryFilter] = useState<string>(initialView.industryFilter);
  const [searchParams, setSearchParams] = useSearchParams();
  /** CH-73：右键状态标记菜单目标行。 */
  const [statusMenu, setStatusMenu] = useState<StatusMenuTarget | null>(null);

  useEffect(() => {
    savePoolViewState({ page, pageSize, nameFilter, addressFilter, industryFilter });
  }, [page, pageSize, nameFilter, addressFilter, industryFilter]);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['pool'] });
    void queryClient.invalidateQueries({ queryKey: ['industries'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  /** CH-51：所属行业下拉选项（全库去重）。 */
  const industriesQuery = useQuery({
    queryKey: ['industries'],
    queryFn: listIndustries,
  });

  const query = useQuery({
    queryKey: ['pool', page, pageSize, nameFilter, addressFilter, industryFilter],
    queryFn: () =>
      listPoolItemsPaged(page, pageSize, {
        ...(nameFilter.trim() !== '' ? { keyword: nameFilter.trim() } : {}),
        ...(addressFilter.trim() !== '' ? { registeredAddress: addressFilter.trim() } : {}),
        ...(industryFilter.trim() !== '' ? { industry: industryFilter.trim() } : {}),
      }),
  });
  const rows: readonly PoolItem[] = useMemo(
    () => [...(query.data?.items ?? [])].sort(comparePool),
    [query.data],
  );

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  async function handleStatusSelect(customerId: number, status: string): Promise<void> {
    setStatusMenu(null);
    try {
      await updateCustomerStatus(customerId, status);
      message.success(`已标记为「${STATUS_META.get(status)?.label ?? status}」`);
      void queryClient.invalidateQueries({ queryKey: ['pool'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    } catch (error: unknown) {
      reportError(error, '标记状态失败');
    }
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

  /** CH-56：?open=<id> 自动打开公共池客户详情（APP 拨号联动跳转）。 */
  useEffect(() => {
    const raw = searchParams.get('open');
    if (raw === null) return;
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) return;
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
    void openDetail(id);
  }, [searchParams, setSearchParams]);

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
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      // CH-73：客户姓名列按状态着色，并展示「姓名(状态名)」
      onCell: (row: PoolItem) => ({
        style: { background: STATUS_META.get(row.status)?.bg ?? 'transparent' },
      }),
      render: (value: string, row: PoolItem) => (
        <Text strong>{`${value}(${STATUS_META.get(row.status)?.label ?? row.status})`}</Text>
      ),
    },
    {
      title: '手机号',
      dataIndex: 'phoneMask',
      key: 'phoneMask',
      render: (_value: string, row: PoolItem) => {
        // CH-59：绝不回退到脱敏 phones / phoneMask，只显示明文。
        const list = poolPhoneLines(row);
        if (list.length === 0) return <Text type="secondary">—</Text>;
        return (
          <Space direction="vertical" size={0}>
            {list.map((phone, index) => (
              <Text key={`${phone}-${index}`}>
                {list.length > 1 ? `手机号${index + 1}：` : ''}
                {phone}
              </Text>
            ))}
          </Space>
        );
      },
    },
    {
      title: '公司名称',
      dataIndex: 'company',
      key: 'company',
      width: 220,
      render: (value: string | null) => <Text>{value ?? '—'}</Text>,
    },
    {
      title: '公司地址',
      dataIndex: 'registeredAddress',
      key: 'registeredAddress',
      width: 280,
      render: (value: string | null) => <Text>{value ?? '—'}</Text>,
    },
    { title: '所属行业', dataIndex: 'industry', key: 'industry', width: 140 },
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
          可按姓名、公司地址、所属行业筛选；手机号列完全明文显示、无星号遮挡，刷新由 WS 事件驱动。
        </Paragraph>
        <Space style={{ marginBottom: 12 }} wrap>
          <Input
            allowClear
            placeholder="姓名模糊搜索"
            style={{ width: 200 }}
            value={nameFilter}
            onChange={(event): void => {
              setNameFilter(event.target.value);
              setPage(1);
            }}
          />
          <Input
            allowClear
            placeholder="公司地址模糊搜索"
            style={{ width: 220 }}
            value={addressFilter}
            onChange={(event): void => {
              setAddressFilter(event.target.value);
              setPage(1);
            }}
          />
          <Select
            showSearch
            allowClear
            placeholder="所属行业下拉选择"
            style={{ width: 180 }}
            value={industryFilter || undefined}
            filterOption={(input, option) => String(option?.value ?? '').includes(input)}
            options={(industriesQuery.data?.items ?? []).map((item) => ({
              value: item,
              label: item,
            }))}
            onChange={(value): void => {
              setIndustryFilter(value ?? '');
              setPage(1);
            }}
          />
          {(nameFilter !== '' || addressFilter !== '' || industryFilter !== '') && (
            <Button
              onClick={(): void => {
                clearPoolViewState(DEFAULT_PAGE_SIZE);
                setNameFilter('');
                setAddressFilter('');
                setIndustryFilter('');
                setPage(1);
                setPageSize(DEFAULT_PAGE_SIZE);
              }}
            >
              清空筛选
            </Button>
          )}
        </Space>
        <Table<PoolItem>
          className="km-row-hover"
          rowKey="id"
          onRow={(row: PoolItem) => ({
            onContextMenu: (event: MouseEvent<HTMLElement>): void => {
              event.preventDefault();
              event.stopPropagation();
              setStatusMenu({
                id: row.id,
                name: row.name,
                x: event.clientX,
                y: event.clientY,
              });
            },
          })}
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
        onChanged={(): void => {
          void queryClient.invalidateQueries({ queryKey: ['pool'] });
          if (detail !== null) void openDetail(detail.id);
        }}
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
      <CustomerStatusContextMenu
        target={statusMenu}
        onClose={(): void => setStatusMenu(null)}
        onSelect={(customerId, status): void => {
          void handleStatusSelect(customerId, status);
        }}
      />
    </Space>
  );
}
