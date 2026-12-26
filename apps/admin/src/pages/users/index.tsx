/**
 * CH-26 用户管理页（KM-PRD-2026-005）：业务主管 / 业务员管理。
 * ADMIN 全量可增删改；SUPERVISOR 仅所辖业务员可编辑/停用；SALES 无入口。
 * 刷新唯一入口仍为 useWsEvent + 手动刷新按钮，零周期轮询。
 */

import { useCallback, useState, type ReactElement } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DEFAULT_PAGE_SIZE, tablePagination } from '../../utils/pagination';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { roleAllows, ROLE } from '@keimai/shared';
import {
  listUsers,
  getUser,
  listSupervisors,
  createUser,
  updateUser,
  disableUser,
  type UserItem,
  type SupervisorOption,
} from '../../api/users';
import { useWsEvent } from '../../hooks/useWsEvent';
import { useAuthStore } from '../../stores/auth';

const { Paragraph, Text } = Typography;

const ROLE_LABEL: Record<string, string> = {
  ADMIN: '超级管理员',
  SUPERVISOR: '业务主管',
  SALES: '业务员',
};

/** 账号脱敏：手机号账号 138****2325；非手机号（含字母/@）原样展示。 */
function maskAccount(account: string): string {
  if (/^1\d{10}$/.test(account)) return `${account.slice(0, 3)}****${account.slice(-4)}`;
  return account;
}

export function UsersPage(): ReactElement {
  const queryClient = useQueryClient();
  const role = useAuthStore((s) => s.role);
  const isAdmin = role !== null && roleAllows(role, ROLE.ADMIN);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [roleFilter, setRoleFilter] = useState<string | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<number | undefined>(undefined);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form] = Form.useForm();

  const reload = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  }, [queryClient]);
  useWsEvent(reload);

  const query = useQuery({
    queryKey: ['users', page, pageSize, roleFilter, statusFilter],
    queryFn: () =>
      listUsers({
        page,
        pageSize,
        ...(roleFilter !== undefined ? { role: roleFilter } : {}),
        ...(statusFilter !== undefined ? { status: statusFilter } : {}),
      }),
  });

  const supervisorsQuery = useQuery({
    queryKey: ['supervisors'],
    queryFn: listSupervisors,
    enabled: isAdmin,
  });

  const saveMutation = useMutation({
    mutationFn: async (values: Record<string, unknown>): Promise<unknown> => {
      if (editingId !== null) {
        return updateUser(editingId, {
          ...(values['name'] !== undefined ? { name: String(values['name']) } : {}),
          ...(isAdmin && values['role'] !== undefined
            ? { role: String(values['role']) as 'SUPERVISOR' | 'SALES' }
            : {}),
          ...(isAdmin && values['supervisorId'] !== undefined
            ? { supervisorId: Number(values['supervisorId']) }
            : {}),
          ...(typeof values['phone'] === 'string' && values['phone'].trim() !== ''
            ? { phone: values['phone'].trim() }
            : {}),
          ...(typeof values['simPhones'] === 'string'
            ? { simPhones: values['simPhones'].trim() }
            : {}),
        });
      }
      return createUser({
        name: String(values['name'] ?? ''),
        account: String(values['account'] ?? ''),
        password: String(values['password'] ?? ''),
        role: String(values['role']) as 'SUPERVISOR' | 'SALES',
        ...(values['supervisorId'] !== undefined
          ? { supervisorId: Number(values['supervisorId']) }
          : {}),
        ...(typeof values['phone'] === 'string' && values['phone'].trim() !== ''
          ? { phone: values['phone'].trim() }
          : {}),
        ...(typeof values['simPhones'] === 'string'
          ? { simPhones: values['simPhones'].trim() }
          : {}),
      });
    },
    onSuccess: () => {
      void message.success(editingId !== null ? '保存成功' : '账号已创建');
      setFormOpen(false);
      setEditingId(null);
      form.resetFields();
      reload();
    },
    onError: (err: unknown) => {
      void message.error(err instanceof Error ? err.message : '操作失败');
    },
  });

  const disableMutation = useMutation({
    mutationFn: (id: number) => disableUser(id),
    onSuccess: () => {
      void message.success('账号已停用');
      reload();
    },
    onError: (err: unknown) => {
      void message.error(err instanceof Error ? err.message : '停用失败');
    },
  });

  const openCreate = (): void => {
    setEditingId(null);
    form.resetFields();
    form.setFieldsValue({ role: ROLE.SALES, status: 1 });
    setFormOpen(true);
  };

  const openEdit = async (id: number): Promise<void> => {
    const user = await getUser(id);
    setEditingId(id);
    form.setFieldsValue({
      name: user.name,
      role: user.role,
      supervisorId: user.supervisorId ?? undefined,
      phone: user.phone ?? undefined,
      simPhones: user.simPhones ?? undefined,
    });
    setFormOpen(true);
  };

  const columns: ColumnsType<UserItem> = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: '姓名', dataIndex: 'name', width: 120 },
    {
      title: '账号',
      dataIndex: 'account',
      width: 150,
      render: (v: string) => maskAccount(v),
    },
    {
      title: '手机号',
      dataIndex: 'phone',
      width: 140,
      render: (v: string | null) =>
        v !== null && v !== '' ? maskAccount(v) : <Text type="secondary">未绑定</Text>,
    },
    {
      title: '主卡 / 副卡',
      dataIndex: 'simPhones',
      width: 220,
      render: (v: string | null) => {
        if (v === null || v === '') return <Text type="secondary">未绑定</Text>;
        const nums = v.split(';').filter(Boolean);
        return (
          <Space direction="vertical" size={0}>
            {nums.map((num, index) => (
              <Text key={`${num}-${index}`}>
                {index === 0 ? '主卡' : `副卡${index}`}：{maskAccount(num)}
              </Text>
            ))}
          </Space>
        );
      },
    },
    {
      title: '角色',
      dataIndex: 'role',
      width: 120,
      render: (v: string) => <Tag color={v === ROLE.ADMIN ? 'red' : v === ROLE.SUPERVISOR ? 'blue' : 'green'}>{ROLE_LABEL[v] ?? v}</Tag>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (v: number) => (v === 1 ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>),
    },
    { title: '所属主管', dataIndex: 'supervisorName', width: 120, render: (v: string | null) => v ?? '—' },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
    },
    {
      title: '操作',
      key: 'action',
      width: 160,
      render: (_: unknown, row: UserItem) => (
        <Space size="small">
          <Button type="link" size="small" onClick={() => void openEdit(row.id)}>
            编辑
          </Button>
          {row.status === 1 && (
            <Button type="link" size="small" danger onClick={() => disableMutation.mutate(row.id)}>
              停用
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="业务主管 / 业务员管理"
      extra={
        <Space>
          <Paragraph style={{ margin: 0, color: '#888' }}>
            {isAdmin ? '可见范围：全部主管与业务员' : '可见范围：我名下的业务员'}
          </Paragraph>
          {isAdmin && (
            <Button type="primary" onClick={openCreate}>
              新增账号
            </Button>
          )}
        </Space>
      }
    >
      <Space style={{ marginBottom: 16 }} wrap>
        <Select
          allowClear
          placeholder="角色筛选"
          style={{ width: 140 }}
          value={roleFilter}
          onChange={(v) => {
            setRoleFilter(v);
            setPage(1);
          }}
          options={[
            { value: ROLE.SUPERVISOR, label: '业务主管' },
            { value: ROLE.SALES, label: '业务员' },
          ]}
        />
        <Select
          allowClear
          placeholder="状态筛选"
          style={{ width: 120 }}
          value={statusFilter}
          onChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          options={[
            { value: 1, label: '启用' },
            { value: 0, label: '停用' },
          ]}
        />
        <Button onClick={reload}>刷新</Button>
      </Space>
      <Table<UserItem>
        rowKey="id"
        columns={columns}
        dataSource={[...(query.data?.items ?? [])]}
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

      <Modal
        title={editingId !== null ? '编辑账号' : '新增账号'}
        open={formOpen}
        onCancel={() => {
          setFormOpen(false);
          setEditingId(null);
        }}
        onOk={() => form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={(v) => saveMutation.mutate(v)}>
          <Form.Item label="姓名" name="name" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input maxLength={64} />
          </Form.Item>
          {editingId === null && (
            <>
              <Form.Item label="账号" name="account" rules={[{ required: true, message: '请输入账号' }]}>
                <Input maxLength={64} placeholder="手机号或其它账号" />
              </Form.Item>
              <Form.Item label="初始密码" name="password" rules={[{ required: true, message: '请输入初始密码' }]}>
                <Input.Password maxLength={128} />
              </Form.Item>
            </>
          )}
          <Form.Item
            label="手机号"
            name="phone"
            rules={[{ pattern: /^1[3-9]\d{9}$/, message: '请输入正确的 11 位手机号' }]}
          >
            <Input maxLength={11} placeholder="选填，11 位手机号" />
          </Form.Item>
          <Form.Item
            label="主卡 / 副卡号码"
            name="simPhones"
            extra="用于 APP 拨号时选择呼出卡；多个号码用分号分隔，第 1 个为主卡，可填纯数字或分号分隔的 11 位手机号"
            rules={[
              {
                pattern: /^(|1[3-9]\d{9}(;1[3-9]\d{9})*)$/,
                message: '格式不正确：多个 11 位手机号用英文分号分隔，第 1 个为主卡',
              },
            ]}
          >
            <Input maxLength={255} placeholder="例如 13800000001;13900000002" />
          </Form.Item>
          <Form.Item label="角色" name="role" rules={[{ required: true }]}>
            <Select
              disabled={!isAdmin || editingId !== null}
              options={[
                { value: ROLE.SUPERVISOR, label: '业务主管' },
                { value: ROLE.SALES, label: '业务员' },
              ]}
            />
          </Form.Item>
          {isAdmin && (
            <Form.Item label="所属主管" name="supervisorId">
              <Select
                allowClear
                placeholder="可选（业务员可指派主管）"
                options={(supervisorsQuery.data ?? []).map((s: SupervisorOption) => ({
                  value: s.id,
                  label: `${s.name}（${s.account}）`,
                }))}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </Card>
  );
}
