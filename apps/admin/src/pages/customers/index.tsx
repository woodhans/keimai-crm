/**
 * B1 客户资料页：xlsx 导入 -> 脱敏列表 -> 详情（明文仅 ADMIN）。
 * 刷新入口唯一：useWsEvent（事件驱动），无任何周期轮询。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Descriptions,
  Drawer,
  Input,
  InputNumber,
  List,
  Modal,
  Space,
  Table,
  Tabs,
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
  listCustomers,
  recycleCustomer,
  type CustomerDetail,
  type CustomerListItem,
  type TrajectoryItem,
} from '../../api/customer';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';
import { downloadTemplate, parseImportWorkbook } from './importTemplate';

const { Title, Paragraph, Text } = Typography;

const PAGE_SIZE = 50;

interface StatusMeta {
  readonly label: string;
  readonly color: string;
}

/** customer.status 中文与标签配色（取值来自基线 DDL 注释）。 */
const STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
  ['PENDING', { label: '待分配', color: 'default' }],
  ['ASSIGNED', { label: '已分配', color: 'blue' }],
  ['CONFIRMED', { label: '已确认', color: 'cyan' }],
  ['VERIFING', { label: '核验中', color: 'processing' }],
  ['PASSED', { label: '已通过', color: 'green' }],
  ['REJECTED', { label: '已拒绝', color: 'red' }],
  ['TIMEOUT', { label: '已超时', color: 'orange' }],
  ['INVALID', { label: '已失效', color: 'volcano' }],
]);

/** customer.pool_status 中文（列表已隐藏该列，仅详情展示）。 */
const POOL_STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
  ['PENDING', { label: '从未分配', color: 'default' }],
  ['POOL', { label: '在公共池', color: 'orange' }],
  ['RETURNED', { label: '已回流', color: 'gold' }],
  ['ASSIGNED', { label: '已分配', color: 'blue' }],
  ['MANUAL', { label: '人工干预', color: 'purple' }],
  ['ARCHIVED', { label: '已归档', color: 'default' }],
  ['FROZEN', { label: '已冻结', color: 'volcano' }],
]);

function statusTag(value: string, meta: ReadonlyMap<string, StatusMeta>): ReactElement {
  const found = meta.get(value);
  return <Tag color={found?.color ?? 'default'}>{found?.label ?? value}</Tag>;
}

export function CustomersPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const queryClient = useQueryClient();
  const [page, setPage] = useState<number>(1);
  const [refreshTick, setRefreshTick] = useState<number>(0);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [trajectory, setTrajectory] = useState<readonly TrajectoryItem[]>([]);
  const [trajectoryOpen, setTrajectoryOpen] = useState<boolean>(false);
  const [assignTarget, setAssignTarget] = useState<CustomerListItem | null>(null);
  const [assigneeId, setAssigneeId] = useState<number | null>(null);
  const [assignReason, setAssignReason] = useState<string>('');

  /** 唯一刷新入口：WS 事件到达后令客户查询失效。 */
  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const query = useQuery({
    queryKey: ['customers', page, refreshTick],
    queryFn: () => listCustomers({ page, pageSize: PAGE_SIZE }),
  });

  /** 明文手机号：按 shared 角色超集仅 ADMIN 可见。 */
  const canPlain: boolean = role !== null && roleAllows(role, ROLE.ADMIN);
  const canManage: boolean = role !== null && roleAllows(role, ROLE.SUPERVISOR);

  const refresh = useCallback((): void => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  async function handleImportFile(file: File): Promise<void> {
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
        `导入完成：共 ${result.total} 行 / 新建 ${result.created} / 重复跳过 ${result.duplicated} / 失败 ${result.failed.length}` +
          (failedReasons.length > 0 ? `（${failedReasons}）` : ''),
      );
      if (parsed.unknownHeaders.length > 0) {
        message.warning(`模板中未识别的列已忽略：${parsed.unknownHeaders.join('、')}`);
      }
      refresh();
    } catch (error: unknown) {
      reportError(error, '导入失败');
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
      message.warning('请填写业务员 ID');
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
    { title: '客户姓名', dataIndex: 'name', key: 'name' },
    {
      title: '手机号',
      dataIndex: 'phoneMask',
      key: 'phoneMask',
      render: (value: string) => <Text>{value}</Text>,
    },
    {
      title: '业务员',
      dataIndex: 'ownerName',
      key: 'ownerName',
      render: (value: string | null, row: CustomerListItem) =>
        row.ownerId === null ? (
          <Tag color="orange">公共池</Tag>
        ) : (
          <Text>{value ?? '—'}</Text>
        ),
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
          <Button
            size="small"
            onClick={(): void => {
              void doClaim(row);
            }}
          >
            抢领
          </Button>
          {canManage && (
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
          {canManage && (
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

  const plainTab =
    canPlain && detail !== null
      ? [
          {
            key: 'plain',
            label: '明文手机号',
            children: <Text copyable>{detail.phonePlain ?? '—'}</Text>,
          },
        ]
      : [];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title={<Title level={4}>客户资料</Title>}
        extra={
          <Space>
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
              <Button type="primary">导入 Excel</Button>
            </Upload>
          </Space>
        }
      >
        <Paragraph type="secondary">
          导入模板为企查查高级搜索导出格式（企业名称 / 法定代表人 / 成立日期 / 注册地址 /
          注册地址邮编 / 有效手机号 / 更多电话）。列表手机号按脱敏展示，明文手机号仅 ADMIN
          在详情中可见。刷新由 WS 事件驱动。
        </Paragraph>
        <Table<CustomerListItem>
          rowKey="id"
          columns={columns}
          dataSource={query.data ?? []}
          loading={query.isLoading}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            onChange: (next: number): void => setPage(next),
          }}
          size="small"
        />
      </Card>

      <Drawer
        title="客户详情"
        open={detailOpen}
        width={560}
        onClose={(): void => setDetailOpen(false)}
      >
        {detail !== null && (
          <>
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
              <Descriptions.Item label="法定代表人">{detail.name}</Descriptions.Item>
              <Descriptions.Item label="手机号">{detail.phoneMask}</Descriptions.Item>
              <Descriptions.Item label="企业名称">{detail.company ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="成立日期">{detail.establishDate ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="注册地址">
                {detail.registeredAddress ?? '—'}
              </Descriptions.Item>
              <Descriptions.Item label="注册地址邮编">
                {detail.registeredZip ?? '—'}
              </Descriptions.Item>
              <Descriptions.Item label="更多电话">{detail.morePhones ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="微信">{detail.wechatId ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="职务">{detail.title ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="备注">{detail.remark}</Descriptions.Item>
              <Descriptions.Item label="来源">{detail.source ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="业务员 / 池状态">
                {detail.ownerId === null ? '公共池' : detail.ownerName ?? '—'} /{' '}
                {statusTag(detail.poolStatus, POOL_STATUS_META)}
              </Descriptions.Item>
              <Descriptions.Item label="状态 / 版本">
                {statusTag(detail.status, STATUS_META)} / {detail.version}
              </Descriptions.Item>
            </Descriptions>
            {plainTab.length > 0 && <Tabs style={{ marginTop: 16 }} items={plainTab} />}
          </>
        )}
      </Drawer>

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
        title="分配客户"
        open={assignTarget !== null}
        onOk={(): void => {
          void doAssign();
        }}
        onCancel={(): void => setAssignTarget(null)}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Space>
            <Text>业务员 ID</Text>
            <InputNumber
              min={1}
              value={assigneeId}
              onChange={(value: number | null): void => setAssigneeId(value)}
            />
          </Space>
          <Input
            placeholder="原因（可选）"
            value={assignReason}
            onChange={(event): void => setAssignReason(event.target.value)}
          />
        </Space>
      </Modal>
    </Space>
  );
}
