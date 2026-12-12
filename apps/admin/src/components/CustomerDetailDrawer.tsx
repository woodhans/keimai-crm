/**
 * 客户详情抽屉：客户资料页与公共池页共用同一实现，保证两处详情完全一致。
 * 明文手机号按 shared 角色超集仅 ADMIN 可见；其余字段两角色展示相同。
 */

import { Descriptions, Drawer, Tabs, Tag, Typography } from 'antd';
import type { ReactElement } from 'react';
import { ROLE, roleAllows } from '@keimai/shared';
import type { CustomerDetail } from '../api/customer';
import { useAuthStore } from '../stores/auth';

const { Text } = Typography;

export interface StatusMeta {
  readonly label: string;
  readonly color: string;
}

/** customer.status 中文与标签配色（取值来自基线 DDL 注释）。 */
export const STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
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
export const POOL_STATUS_META: ReadonlyMap<string, StatusMeta> = new Map([
  ['PENDING', { label: '从未分配', color: 'default' }],
  ['POOL', { label: '在公共池', color: 'orange' }],
  ['RETURNED', { label: '已回流', color: 'gold' }],
  ['ASSIGNED', { label: '已分配', color: 'blue' }],
  ['MANUAL', { label: '人工干预', color: 'purple' }],
  ['ARCHIVED', { label: '已归档', color: 'default' }],
  ['FROZEN', { label: '已冻结', color: 'volcano' }],
]);

export function statusTag(
  value: string,
  meta: ReadonlyMap<string, StatusMeta>,
): ReactElement {
  const found = meta.get(value);
  return <Tag color={found?.color ?? 'default'}>{found?.label ?? value}</Tag>;
}

interface CustomerDetailDrawerProps {
  readonly detail: CustomerDetail | null;
  readonly open: boolean;
  readonly onClose: () => void;
}

export function CustomerDetailDrawer({
  detail,
  open,
  onClose,
}: CustomerDetailDrawerProps): ReactElement {
  const role = useAuthStore((state) => state.role);
  /** 明文手机号：按 shared 角色超集仅 ADMIN 可见。 */
  const canPlain: boolean = role !== null && roleAllows(role, ROLE.ADMIN);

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
    <Drawer title="客户详情" open={open} width={560} onClose={onClose}>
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
  );
}
