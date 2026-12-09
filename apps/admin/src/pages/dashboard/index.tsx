/**
 * B6 首页看板：11 项指标卡 + 回流/标签分布 + Top10 + 待补录。
 * 取数只用 GET /dashboard/daily；刷新唯一入口 useWsEvent（零周期轮询）。
 * ADMIN 全量 / SUPERVISOR 所辖由后端按角色收窄 scope；SALES 由 meta requiredRole 拦在页外。
 */

import { useCallback } from 'react';
import { Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDailyMetrics, type DailyMetrics } from '../../api/dashboard';
import { BizError } from '../../api/client';
import { useWsEvent } from '../../hooks/useWsEvent';

const { Title, Paragraph, Text } = Typography;

function pct(value: string): number {
  const parsed: number = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function DashboardPage(): JSX.Element {
  const queryClient = useQueryClient();
  const handleWsEvent = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }, [queryClient]);
  useWsEvent(handleWsEvent);

  const query = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => getDailyMetrics(),
    retry: 1,
  });

  if (query.isError) {
    const error: unknown = query.error;
    message.error(error instanceof BizError ? error.message : '看板取数失败');
  }
  const data: DailyMetrics | undefined = query.data;

  const metrics: ReadonlyArray<{ key: string; label: string; value: string | number }> = data
    ? [
        { key: 'm01', label: '新增客户', value: data.m01_new_customers },
        { key: 'm02', label: '有效通话', value: data.m02_valid_calls },
        { key: 'm03', label: '总通话', value: data.m03_total_calls },
        { key: 'm04', label: '接通率', value: data.m04_connect_rate },
        { key: 'm05', label: '回流客户', value: data.m05_returned_customers },
        { key: 'm06', label: '新增业务标签', value: data.m06_biz_tag_new },
        { key: 'm09a', label: '公共池总量', value: data.m09_pool_total },
        { key: 'm09b', label: '池内回流', value: data.m09_pool_returned },
        { key: 'm09c', label: '从未分配', value: data.m09_pool_never_assigned },
        { key: 'm10', label: '微信通过', value: data.m10_wechat_passed },
        { key: 'm11', label: '跟进率', value: data.m11_follow_up_rate },
      ]
    : [];

  const rankingColumns: ColumnsType<Record<string, unknown>> = [
    { title: '#', key: 'idx', width: 50, render: (_v, _r, i) => i + 1 },
    {
      title: '业务员',
      key: 'sales',
      render: (_v, row) => String(row.salesName ?? row.salesId ?? '—'),
    },
    { title: '有效通话', key: 'calls', render: (_v, row) => String(row.validCalls ?? '—') },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title={<Title level={4}>首页看板 {data?.statDate ?? ''}</Title>}>
        <Paragraph type="secondary">
          {data === undefined
            ? '加载中…'
            : `统计口径：${data.scope.scopeType}（scopeId=${data.scope.scopeId}）；数据由 WS 事件驱动刷新。`}
        </Paragraph>
        <Row gutter={[12, 12]}>
          {metrics.map((item) => (
            <Col key={item.key} xs={12} sm={8} md={6} lg={4}>
              <Card size="small">
                <Statistic title={item.label} value={item.value} />
              </Card>
            </Col>
          ))}
        </Row>
      </Card>

      <Row gutter={[12, 12]}>
        <Col xs={24} md={8}>
          <Card title="接通率 / 跟进率">
            <Paragraph>接通率</Paragraph>
            <Progress percent={pct(data?.m04_connect_rate ?? '0')} />
            <Paragraph>跟进率</Paragraph>
            <Progress percent={pct(data?.m11_follow_up_rate ?? '0')} />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title="回流 / 标签分布">
            <Paragraph>
              当日回流客户 <Text strong>{data?.m05_returned_customers ?? 0}</Text>；池内回流{' '}
              <Text strong>{data?.m09_pool_returned ?? 0}</Text>；从未分配{' '}
              <Text strong>{data?.m09_pool_never_assigned ?? 0}</Text>。
            </Paragraph>
            <Paragraph>
              新增业务标签 <Tag color="blue">{data?.m06_biz_tag_new ?? 0}</Tag>（来源：GET
              /dashboard/daily 现算指标）
            </Paragraph>
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title="待补录">
            <Statistic
              title="跟进待补录条数"
              value={data?.m11_pending_supplement ?? 0}
              suffix="条"
            />
            <Paragraph type="secondary">明细在「沟通记录 → 待补录」页查看。</Paragraph>
          </Card>
        </Col>
      </Row>

      <Card title="Top10 业务员">
        <Table<Record<string, unknown>>
          rowKey={(_row: Record<string, unknown>, index?: number) => String(index ?? 0)}
          columns={rankingColumns}
          dataSource={[...(data?.m07_sales_ranking ?? [])].slice(0, 10)}
          pagination={false}
          size="small"
        />
      </Card>
    </Space>
  );
}
