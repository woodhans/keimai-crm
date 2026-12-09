/**
 * B2 任务页：分配 / 回收（仅 A/⚠️S，按 shared roleAllows(SUPERVISOR) 判定）。
 * 复用 B1 的 assignCustomer / recycleCustomer；刷新唯一入口 useWsEvent。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Drawer,
  Input,
  InputNumber,
  List,
  Modal,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE, roleAllows } from '@keimai/shared';
import {
  assignCustomer,
  getTrajectory,
  listCustomers,
  recycleCustomer,
  type CustomerListItem,
  type TrajectoryItem,
} from '../../api/customer';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';

const { Paragraph, Text } = Typography;

export function TasksPage(): ReactElement {
  const role = useAuthStore((state) => state.role);
  const canManage: boolean = role !== null && roleAllows(role, ROLE.SUPERVISOR);
  const queryClient = useQueryClient();
  const [assignTarget, setAssignTarget] = useState<CustomerListItem | null>(null);
  const [assigneeId, setAssigneeId] = useState<number | null>(null);
  const [assignReason, setAssignReason] = useState<string>('');
  const [recycleReason, setRecycleReason] = useState<string>('');
  const [trajectory, setTrajectory] = useState<readonly TrajectoryItem[]>([]);
  const [trajectoryOpen, setTrajectoryOpen] = useState<boolean>(false);

  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const query = useQuery({ queryKey: ['tasks'], queryFn: () => listCustomers() });
  const rows: readonly CustomerListItem[] = (query.data ?? []).filter(
    (row: CustomerListItem) => row.ownerId !== null,
  );

  function reportError(error: unknown, fallback: string): void {
    message.error(error instanceof BizError ? error.message : fallback);
  }

  function invalidate(): void {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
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
      invalidate();
    } catch (error: unknown) {
      reportError(error, '分配失败');
    }
  }

  async function doRecycle(row: CustomerListItem): Promise<void> {
    try {
      await recycleCustomer(row.id, {
        version: row.version,
        ...(recycleReason.length > 0 ? { reasonCode: recycleReason } : {}),
      });
      message.success('已回收至公共池');
      invalidate();
    } catch (error: unknown) {
      reportError(error, '回收失败');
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

  const columns: ColumnsType<CustomerListItem> = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 80 },
    { title: '姓名', dataIndex: 'name', key: 'name' },
    { title: '手机号（脱敏）', dataIndex: 'phoneMask', key: 'phoneMask' },
    {
      title: '归属',
      dataIndex: 'ownerId',
      key: 'ownerId',
      render: (value: number | null) => String(value ?? '—'),
    },
    { title: '状态', dataIndex: 'status', key: 'status' },
    { title: '版本', dataIndex: 'version', key: 'version', width: 80 },
    {
      title: '操作',
      key: 'actions',
      width: 220,
      render: (_value: unknown, row: CustomerListItem) => (
        <Space size="small">
          <Button
            size="small"
            onClick={(): void => {
              void openTrajectory(row.id);
            }}
          >
            轨迹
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

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title="分配 / 任务 / 回收">
        <Paragraph type="secondary">
          分配与回收仅 ADMIN / SUPERVISOR（代操作留痕）；操作使用乐观锁 version，刷新由 WS
          事件驱动。
        </Paragraph>
        <Space style={{ marginBottom: 12 }}>
          <Text>回收原因码（可选）</Text>
          <Input
            allowClear
            placeholder="如 POOL_RETURN_REASON"
            value={recycleReason}
            onChange={(event): void => setRecycleReason(event.target.value)}
          />
        </Space>
        <Table<CustomerListItem>
          rowKey="id"
          columns={columns}
          dataSource={[...rows]}
          loading={query.isLoading}
          pagination={{ pageSize: 50 }}
          size="small"
        />
      </Card>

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
