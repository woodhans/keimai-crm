/**
 * 客户详情抽屉：客户资料页与公共池页共用同一实现，保证两处详情完全一致。
 * 明文手机号按 shared 的 canReadPlainPhoneForCustomer 判定（CH-45 起所有已登录角色可见），
 * 「编辑手机号」仍仅 ADMIN（后端 @RequireRoles(ADMIN)）。
 */

import { Button, Descriptions, Divider, Drawer, Input, Modal, Space, Tag, Typography, message } from 'antd';
import { useState, type ReactElement } from 'react';
import { ROLE, roleAllows, canReadPlainPhoneForCustomer } from '@keimai/shared';
import { updateCustomerPhones, updateCustomerRemark, type CustomerDetail } from '../api/customer';
import { BizError } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { CustomerCommunicationRecords } from './CustomerCommunicationRecords';

const { Text } = Typography;

export interface StatusMeta {
  readonly label: string;
  readonly color: string;
  /** CH-73：客户姓名列的浅色背景（八态各一色）。 */
  readonly bg: string;
}

/** customer.status 中文与标签配色（取值来自基线 DDL 注释）。 */
export const STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
  ['PENDING', { label: '待分配', color: 'default', bg: '#F0F0F0' }],
  ['ASSIGNED', { label: '已分配', color: 'blue', bg: '#E6F4FF' }],
  ['CONFIRMED', { label: '已确认', color: 'cyan', bg: '#E6FFFB' }],
  ['VERIFING', { label: '核验中', color: 'processing', bg: '#F9F0FF' }],
  ['PASSED', { label: '已通过', color: 'green', bg: '#F6FFED' }],
  ['REJECTED', { label: '已拒绝', color: 'red', bg: '#FFF1F0' }],
  ['TIMEOUT', { label: '已超时', color: 'orange', bg: '#FFF7E6' }],
  ['INVALID', { label: '已失效', color: 'volcano', bg: '#FFF0F6' }],
]);

/** customer.pool_status 中文（列表已隐藏该列，仅详情展示）。 */
export const POOL_STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
  ['PENDING', { label: '从未分配', color: 'default', bg: '#F0F0F0' }],
  ['POOL', { label: '在公共池', color: 'orange', bg: '#FFF7E6' }],
  ['RETURNED', { label: '已回流', color: 'gold', bg: '#FFFBEB' }],
  ['ASSIGNED', { label: '已分配', color: 'blue', bg: '#E6F4FF' }],
  ['MANUAL', { label: '人工干预', color: 'purple', bg: '#F9F0FF' }],
  ['ARCHIVED', { label: '已归档', color: 'default', bg: '#F5F5F5' }],
  ['FROZEN', { label: '已冻结', color: 'volcano', bg: '#FFF1F0' }],
]);

export function statusTag(
  value: string,
  meta: ReadonlyMap<string, StatusMeta>,
): ReactElement {
  const found = meta.get(value);
  return <Tag color={found?.color ?? 'default'}>{found?.label ?? value}</Tag>;
}

/** V2.2：按「手机号1 / 手机号2 / 手机号3」逐号展示。 */
function phoneDescriptionItems(prefix: string, values: readonly string[]): ReactElement[] {
  if (values.length === 0) {
    return [<Descriptions.Item key={`${prefix}-empty`} label={`${prefix}1`}>—</Descriptions.Item>];
  }
  return values.map((value, index) => (
    <Descriptions.Item key={`${prefix}-${index}-${value}`} label={`${prefix}${index + 1}`}>
      {value || '—'}
    </Descriptions.Item>
  ));
}

interface CustomerDetailDrawerProps {
  readonly detail: CustomerDetail | null;
  readonly open: boolean;
  readonly onClose: () => void;
  /** 管理员改手机号成功后通知父组件刷新列表 / 详情。 */
  readonly onChanged?: () => void;
}

export function CustomerDetailDrawer({
  detail,
  open,
  onClose,
  onChanged,
}: CustomerDetailDrawerProps): ReactElement {
  const role = useAuthStore((state) => state.role);
  const userId = useAuthStore((state) => state.user?.id ?? null);
  /** 明文手机号：与后端 detail 共用 canReadPlainPhoneForCustomer 单一来源（CH-45 起全角色可见）。 */
  const canPlain: boolean =
    role !== null &&
    userId !== null &&
    detail !== null &&
    canReadPlainPhoneForCustomer(role, detail.ownerId, userId);
  /** 编辑手机号是写操作，接口 @RequireRoles(ADMIN)，与明文可见性解耦。 */
  const canEditPhone: boolean = role !== null && roleAllows(role, ROLE.ADMIN);
  const [editing, setEditing] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [phoneDraft, setPhoneDraft] = useState<string>('');
  const [moreDraft, setMoreDraft] = useState<string>('');
  const [editingRemark, setEditingRemark] = useState<boolean>(false);
  const [remarkDraft, setRemarkDraft] = useState<string>('');

  function startEdit(): void {
    if (detail === null) return;
    setPhoneDraft(detail.phonePlainList.join(';') || detail.phoneMask);
    setMoreDraft(detail.morePhones ?? '');
    setEditing(true);
  }

  async function saveEdit(): Promise<void> {
    if (detail === null) return;
    if (phoneDraft.trim() === '') {
      message.warning('请填写有效手机号');
      return;
    }
    setSaving(true);
    try {
      await updateCustomerPhones(detail.id, {
        phone: phoneDraft.trim(),
        morePhones: moreDraft,
      });
      message.success('手机号已更新');
      setEditing(false);
      onChanged?.();
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '修改手机号失败');
    } finally {
      setSaving(false);
    }
  }

  function startEditRemark(): void {
    if (detail === null) return;
    setRemarkDraft(detail.remark ?? '');
    setEditingRemark(true);
  }

  async function saveRemark(): Promise<void> {
    if (detail === null) return;
    setSaving(true);
    try {
      await updateCustomerRemark(detail.id, remarkDraft);
      message.success('备注已保存');
      setEditingRemark(false);
      onChanged?.();
    } catch (error: unknown) {
      message.error(error instanceof BizError ? error.message : '保存备注失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      title="客户详情"
      open={open}
      width={560}
      onClose={onClose}
      extra={
        detail !== null && (
          <Space size="small">
            <Button size="small" onClick={startEditRemark}>
              编辑备注
            </Button>
            {canEditPhone && (
              <Button size="small" onClick={startEdit}>
                编辑手机号
              </Button>
            )}
          </Space>
        )
      }
    >
      {detail !== null && (
        <>
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="ID">{detail.id}</Descriptions.Item>
            <Descriptions.Item label="法定代表人">{detail.name}</Descriptions.Item>
            {phoneDescriptionItems(
              '手机号',
              canPlain && detail.phonePlainList.length > 0 ? detail.phonePlainList : detail.phones,
            )}
            <Descriptions.Item label="企业名称">{detail.company ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="成立日期">{detail.establishDate ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="公司地址">
              {detail.registeredAddress ?? '—'}
            </Descriptions.Item>
            <Descriptions.Item label="所属行业">{detail.industry ?? '—'}</Descriptions.Item>
            {phoneDescriptionItems('更多电话', detail.morePhoneList)}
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
          <Divider orientation="left" style={{ marginTop: 16 }}>
            沟通记录
          </Divider>
          <CustomerCommunicationRecords customerId={detail.id} />
        </>
      )}

      <Modal
        title="编辑手机号"
        open={editing}
        confirmLoading={saving}
        onOk={(): void => {
          void saveEdit();
        }}
        onCancel={(): void => setEditing(false)}
        okText="保存"
        cancelText="取消"
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Typography.Text type="secondary">
            多个号码请用「;」分隔；有效手机号只识别 11 位大陆手机号，更多电话可含固话。
          </Typography.Text>
          <Input.TextArea
            rows={2}
            placeholder="有效手机号，如 13501829955;15918721909"
            value={phoneDraft}
            onChange={(event): void => setPhoneDraft(event.target.value)}
          />
          <Input.TextArea
            rows={2}
            placeholder="更多电话，如 0734-8213379;13501973755"
            value={moreDraft}
            onChange={(event): void => setMoreDraft(event.target.value)}
          />
        </Space>
      </Modal>

      <Modal
        title="编辑客户备注"
        open={editingRemark}
        confirmLoading={saving}
        onOk={(): void => {
          void saveRemark();
        }}
        onCancel={(): void => setEditingRemark(false)}
        okText="保存"
        cancelText="取消"
      >
        <Input.TextArea
          rows={4}
          showCount
          placeholder="填写客户备注（不限制字数）"
          value={remarkDraft}
          onChange={(event): void => setRemarkDraft(event.target.value)}
        />
      </Modal>
    </Drawer>
  );
}
