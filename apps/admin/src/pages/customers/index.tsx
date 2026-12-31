/**
 * B1 客户资料页：xlsx 导入 -> 脱敏列表 -> 详情（明文仅 ADMIN）。
 * 刷新入口唯一：useWsEvent（事件驱动），无任何周期轮询。
 */

import { useCallback, useMemo, useState, type MouseEvent, type ReactElement } from 'react';
import {
  Button,
  Card,
  Input,
  List,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DUPLICATE_POLICY,
  ROLE,
  roleAllows,
  type CustomerImportResponse,
} from '@keimai/shared';
import {
  assignCustomer,
  claimCustomer,
  getCustomer,
  getTrajectory,
  importCustomers,
  listIndustries,
  listCustomersPaged,
  recycleCustomer,
  updateCustomerStatus,
  type CustomerDetail,
  type CustomerListItem,
  type TrajectoryItem,
} from '../../api/customer';
import { BizError } from '../../api/client';
import {
  CustomerDetailDrawer,
  STATUS_META,
  statusTag,
} from '../../components/CustomerDetailDrawer';
import { CustomerStatusContextMenu, type StatusMenuTarget } from '../../components/CustomerStatusContextMenu';
import { listUsers, type UserItem } from '../../api/users';
import { useWsEvent } from '../../hooks/useWsEvent';
import { readAutoJump, setAutoJump } from '../../hooks/callDialingBus';
import { useAuthStore } from '../../stores/auth';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { downloadTemplate, parseImportWorkbook } from './importTemplate';

const { Title, Paragraph, Text } = Typography;

export function CustomersPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const currentUserId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [nameFilter, setNameFilter] = useState<string>('');
  const [industryFilter, setIndustryFilter] = useState<string>('');
  const [addressFilter, setAddressFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  /** CH-71：按归属业务员筛选（仅 ADMIN / SUPERVISOR 可见）。 */
  const [ownerFilter, setOwnerFilter] = useState<number | undefined>(undefined);
  /** CH-73：右键状态标记菜单目标行。 */
  const [statusMenu, setStatusMenu] = useState<StatusMenuTarget | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [trajectory, setTrajectory] = useState<readonly TrajectoryItem[]>([]);
  const [trajectoryOpen, setTrajectoryOpen] = useState<boolean>(false);
  const [assignTarget, setAssignTarget] = useState<CustomerListItem | null>(null);
  const [assigneeId, setAssigneeId] = useState<number | null>(null);
  const [assignReason, setAssignReason] = useState<string>('');
  const [autoJump, setAutoJumpState] = useState<boolean>(readAutoJump);
  /** CH-62：导入期间全页遮罩 + 屏蔽所有交互。 */
  const [importing, setImporting] = useState<boolean>(false);

  /** 唯一刷新入口：WS 事件到达后令客户查询失效。 */
  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
    void queryClient.invalidateQueries({ queryKey: ['industries'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  /** CH-51：所属行业下拉选项（全库去重）。 */
  const industriesQuery = useQuery({
    queryKey: ['industries'],
    queryFn: listIndustries,
  });

  /** CH-71：业务员筛选项——后端已按角色收窄（ADMIN 全部主管+业务员，SUPERVISOR 仅所辖业务员）。 */
  const ownerUsersQuery = useQuery({
    queryKey: ['owner-filter-users', role, currentUserId],
    queryFn: () => listUsers({ page: 1, pageSize: 200, status: 1 }),
    enabled: role === ROLE.ADMIN || role === ROLE.SUPERVISOR,
  });

  const query = useQuery({
    queryKey: [
      'customers',
      page,
      pageSize,
      refreshTick,
      nameFilter,
      industryFilter,
      addressFilter,
      statusFilter,
      ownerFilter,
    ],
    queryFn: () =>
      listCustomersPaged({
        page,
        pageSize,
        ...(ownerFilter !== undefined ? { ownerFilterId: ownerFilter } : {}),
        ...(nameFilter.trim() !== '' ? { keyword: nameFilter.trim() } : {}),
        ...(industryFilter.trim() !== '' ? { industry: industryFilter.trim() } : {}),
        ...(addressFilter.trim() !== '' ? { registeredAddress: addressFilter.trim() } : {}),
        ...(statusFilter !== undefined ? { status: statusFilter } : {}),
      }),
  });
  const rows: readonly CustomerListItem[] = query.data?.items ?? [];

  /** 分配弹窗可选业务员：ADMIN 全部业务员+主管；SUPERVISOR 仅其下辖业务员。 */
  const assigneeQuery = useQuery({
    queryKey: ['assignee-options', role, currentUserId],
    queryFn: () => listUsers({ page: 1, pageSize: 200, status: 1 }),
    enabled: assignTarget !== null,
  });
  const assigneeOptions = useMemo((): readonly { value: number; label: string }[] => {
    const all: readonly UserItem[] = assigneeQuery.data?.items ?? [];
    if (role === ROLE.ADMIN) {
      return all
        .filter((u) => u.role === ROLE.SALES || u.role === ROLE.SUPERVISOR)
        .map((u) => ({ value: u.id, label: `${u.name}（${u.account}）` }));
    }
    if (role === ROLE.SUPERVISOR) {
      return all
        .filter((u) => u.role === ROLE.SALES && u.supervisorId === currentUserId)
        .map((u) => ({ value: u.id, label: `${u.name}（${u.account}）` }));
    }
    return [];
  }, [assigneeQuery.data, role, currentUserId]);

  const canManage: boolean = role !== null && roleAllows(role, ROLE.SUPERVISOR);

  const refresh = useCallback((): void => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  async function handleStatusSelect(customerId: number, status: string): Promise<void> {
    setStatusMenu(null);
    try {
      await updateCustomerStatus(customerId, status);
      message.success(`已标记为「${STATUS_META.get(status)?.label ?? status}」`);
      refresh();
    } catch (error: unknown) {
      reportError(error, '标记状态失败');
    }
  }

  async function handleImportFile(file: File): Promise<void> {
    if (importing) return;
    setImporting(true);
    try {
      const bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
      // 先定位表头行再映射：企查查导出第 1 行是免责声明，不能当表头用。
      const parsed = parseImportWorkbook(bytes);
      const result: CustomerImportResponse = await importCustomers({
        importJobId: globalThis.crypto.randomUUID(),
        duplicatePolicy: DUPLICATE_POLICY.SKIP,
        rows: parsed.rows,
      });
      const failedReasons = result.failed
        .slice(0, 3)
        .map((item) => `第 ${item.rowIndex + 1} 行：${item.reason}`)
        .join('；');
      message.success(
        `导入完成：共 ${result.total} 行 / 新建 ${result.created} / 更新 ${result.updated} / 失败 ${result.failed.length}` +
          (failedReasons.length > 0 ? `（${failedReasons}）` : ''),
      );
      if (parsed.unknownHeaders.length > 0) {
        message.warning(`模板中未识别的列已忽略：${parsed.unknownHeaders.join('、')}`);
      }
      refresh();
    } catch (error: unknown) {
      reportError(error, '导入失败');
    } finally {
      setImporting(false);
    }
  }

  async function openDetail(id: number): Promise<void> {
    try {
      const value = await getCustomer(id);
      setDetail(value);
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
      reportError(error, '读取客户轨迹失败');
    }
  }

  async function doClaim(row: CustomerListItem): Promise<void> {
    try {
      await claimCustomer(row.id, { version: row.version });
      message.success('抢领成功');
      refresh();
    } catch (error: unknown) {
      reportError(error, '抢领失败');
    }
  }

  async function doRecycle(row: CustomerListItem): Promise<void> {
    try {
      await recycleCustomer(row.id, { version: row.version });
      message.success('已回收至公共池');
      refresh();
    } catch (error: unknown) {
      reportError(error, '回收失败');
    }
  }

  async function doAssign(): Promise<void> {
    if (assignTarget === null || assigneeId === null) {
      message.warning('请选择要分配的业务员');
      return;
    }
    try {
      await assignCustomer(assignTarget.id, {
        assigneeId,
        version: assignTarget.version,
        ...(assignReason.length > 0 ? { reason: assignReason } : {}),
      });
      message.success('分配成功');
      setAssignTarget(null);
      refresh();
    } catch (error: unknown) {
      reportError(error, '分配失败');
    }
  }

  const columns: ColumnsType<CustomerListItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    {
      title: '客户姓名',
      dataIndex: 'name',
      key: 'name',
      // CH-73：客户姓名列按状态着色，并展示「姓名(状态名)」
      onCell: (row: CustomerListItem) => ({
        style: { background: STATUS_META.get(row.status)?.bg ?? 'transparent' },
      }),
      render: (value: string, row: CustomerListItem) => (
        <Text strong>{`${value}(${STATUS_META.get(row.status)?.label ?? row.status})`}</Text>
      ),
    },
    {
      title: '手机号',
      dataIndex: 'phoneMask',
      key: 'phoneMask',
      render: (_value: string, row: CustomerListItem) => {
        const plainList = row.phonePlainList ?? [];
        const fallback = row.phones.length > 0 ? row.phones : [row.phoneMask];
        const list = plainList.length > 0 ? plainList : fallback;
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
      title: '客户归属',
      key: 'ownerPath',
      width: 220,
      render: (_value: unknown, row: CustomerListItem) =>
        row.ownerId === null ? (
          <Space size={4} wrap>
            <Tag color="orange">公共池</Tag>
            {row.ownerPath && <Text type="secondary">曾归属：{row.ownerPath}</Text>}
          </Space>
        ) : (
          <Text>{row.ownerPath ?? row.ownerName ?? `#${row.ownerId}`}</Text>
        ),
    },
    { title: '所属行业', dataIndex: 'industry', key: 'industry', width: 140 },
    {
      title: '公司地址',
      dataIndex: 'registeredAddress',
      key: 'registeredAddress',
      width: 280,
      render: (value: string | null) => <Text>{value ?? '—'}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (value: string) => statusTag(value, STATUS_META),
    },
    {
      title: '操作',
      key: 'actions',
      width: 300,
      render: (_value: unknown, row: CustomerListItem) => (
        <Space size="small" wrap>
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
            onClick={(): void => {
              void openTrajectory(row.id);
            }}
          >
            轨迹
          </Button>
          {row.ownerId === null && (
            <Button
              size="small"
              onClick={(): void => {
                void doClaim(row);
              }}
            >
              抢领
            </Button>
          )}
          {row.ownerId === null && canManage && (
            <Button
              size="small"
              onClick={(): void => {
                setAssignTarget(row);
                setAssigneeId(null);
                setAssignReason('');
              }}
            >
              分配
            </Button>
          )}
          {row.ownerId !== null && canManage && (
            <Button
              size="small"
              danger
              onClick={(): void => {
                void doRecycle(row);
              }}
            >
              回收
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      {/* CH-62 修复：antd Spin fullscreen 不渲染 children，必须与页面内容并列，不能包裹页面。 */}
      <Spin
        fullscreen
        spinning={importing}
        tip="正在导入客户数据，请稍候（请勿关闭页面）…"
      />
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title={<Title level={4}>客户资料</Title>}
        extra={
          <Space>
            <Switch
              size="small"
              checked={autoJump}
              onChange={(value: boolean): void => {
                setAutoJump(value);
                setAutoJumpState(value);
              }}
            />
            <Text type="secondary">APP 拨号自动跳转公共池</Text>
            <Button
              onClick={(): void => {
                downloadTemplate();
              }}
            >
              下载导入模板
            </Button>
            <Upload
              accept=".xlsx,.xls"
              showUploadList={false}
              beforeUpload={(file): boolean => {
                void handleImportFile(file);
                return false;
              }}
            >
              <Button type="primary" loading={importing} disabled={importing}>
                导入 Excel
              </Button>
            </Upload>
          </Space>
        }
      >
        <Paragraph type="secondary">
          导入模板为企查查高级搜索导出格式（企业名称 / 法定代表人 / 成立日期 / 注册地址 /
          所属行业 / 有效手机号 / 更多电话）。再次导入按「法定代表人 + 企业名称」更新已有客户。
          多手机号按「;」展示为手机号1/2/3，列表与详情均显示完整号码，修改仅 ADMIN 可用。刷新由 WS 事件驱动。
        </Paragraph>
        <Space style={{ marginBottom: 12 }} wrap>
          <Input
            allowClear
            placeholder="姓名模糊搜索"
            style={{ width: 220 }}
            value={nameFilter}
            onChange={(event): void => {
              setNameFilter(event.target.value);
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
          {(role === ROLE.ADMIN || role === ROLE.SUPERVISOR) && (
            <Select<number>
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="业务员筛选（全部）"
              style={{ width: 200 }}
              value={ownerFilter}
              options={(ownerUsersQuery.data?.items ?? []).map((user: UserItem) => ({
                value: user.id,
                label: `${user.name}（${user.role === ROLE.SUPERVISOR ? '主管' : '业务员'}）`,
              }))}
              onChange={(value): void => {
                setOwnerFilter(value);
                setPage(1);
              }}
            />
          )}
          <Select<string>
            allowClear
            placeholder="状态筛选"
            style={{ width: 160 }}
            value={statusFilter}
            options={[...STATUS_META.entries()].map(([value, meta]) => ({
              value,
              label: meta.label,
            }))}
            onChange={(value): void => {
              setStatusFilter(value);
              setPage(1);
            }}
          />
          {(nameFilter !== '' ||
            industryFilter !== '' ||
            addressFilter !== '' ||
            statusFilter !== undefined ||
            ownerFilter !== undefined) && (
            <Button
              onClick={(): void => {
                setNameFilter('');
                setIndustryFilter('');
                setAddressFilter('');
                setStatusFilter(undefined);
                setOwnerFilter(undefined);
                setPage(1);
              }}
            >
              清空筛选
            </Button>
          )}
        </Space>
        <Table<CustomerListItem>
          className="km-row-hover"
          rowKey="id"
          onRow={(row: CustomerListItem) => ({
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
          refresh();
          if (detail !== null) void openDetail(detail.id);
        }}
      />

      <Modal
        title="客户轨迹"
        open={trajectoryOpen}
        footer={null}
        onCancel={(): void => setTrajectoryOpen(false)}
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
      </Modal>

      <Modal
        title={assignTarget !== null ? `分配客户 · ${assignTarget.name}` : '分配客户'}
        open={assignTarget !== null}
        onOk={(): void => {
          void doAssign();
        }}
        onCancel={(): void => setAssignTarget(null)}
        confirmLoading={assigneeQuery.isLoading}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space>
            <Text strong>客户公司名称：</Text>
            <Text type="secondary">{assignTarget?.company || '—'}</Text>
          </Space>
          <Space>
            <Text>分配给</Text>
            <Select<number>
              style={{ width: 260 }}
              placeholder={role === ROLE.SUPERVISOR ? '选择下辖业务员' : '选择业务员 / 业务主管'}
              value={assigneeId}
              options={[...assigneeOptions]}
              showSearch
              optionFilterProp="label"
              loading={assigneeQuery.isLoading}
              onChange={(value: number): void => setAssigneeId(value)}
            />
          </Space>
          <Input
            placeholder="备注（可选）"
            value={assignReason}
            onChange={(event): void => setAssignReason(event.target.value)}
          />
        </Space>
      </Modal>
      </Space>
      <CustomerStatusContextMenu
        target={statusMenu}
        onClose={(): void => setStatusMenu(null)}
        onSelect={(customerId, status): void => {
          void handleStatusSelect(customerId, status);
        }}
      />
    </>
  );
}
