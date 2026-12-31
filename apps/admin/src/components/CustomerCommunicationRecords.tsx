/**
 * CH-56：客户沟通记录（公共池 / 客户资料详情抽屉共用）。
 * 数据来源 GET /calls?customerId=<id>，与「沟通 → 通话」同源同权限范围。
 */

import { Empty, List, Space, Tag, Typography } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { listCalls } from '../api/calls';
import { CallNoteEditor } from './CallNoteEditor';
import { RecordingPlayerButton } from './RecordingPlayerButton';

const { Text } = Typography;

interface CustomerCommunicationRecordsProps {
  readonly customerId: number;
}

export function CustomerCommunicationRecords({
  customerId,
}: CustomerCommunicationRecordsProps): ReactElement {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['customer-calls', customerId],
    queryFn: () => listCalls({ customerId }, 100),
  });
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['customer-calls', customerId] });
    void queryClient.invalidateQueries({ queryKey: ['calls'] });
  };
  const items = query.data ?? [];

  if (items.length === 0) {
    return <Empty description="该客户暂无沟通记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return (
    <List
      size="small"
      dataSource={[...items]}
      renderItem={(row) => (
        <List.Item>
          <Space direction="vertical" size={2} style={{ width: '100%' }}>
            <Space wrap size={6}>
              <Text strong>{row.dialAt ? new Date(row.dialAt).toLocaleString('zh-CN') : '—'}</Text>
              <Tag color={row.isValid === 1 ? 'green' : 'red'}>
                {row.isValid === 1 ? '有效沟通' : '无效沟通'}
              </Tag>
              <Text type="secondary">时长 {row.durationSec}s</Text>
              {row.salesName && <Text type="secondary">业务员 {row.salesName}</Text>}
              {row.dialedPhoneMask && <Text type="secondary">{row.dialedPhoneMask}</Text>}
              {row.hasRecording && (
                <RecordingPlayerButton
                  recordingUrl={row.recordingUrl}
                  title={`通话录音 #${row.id}`}
                />
              )}
            </Space>
            {row.note && <Text type="secondary">备注：{row.note}</Text>}
            <CallNoteEditor callSessionId={row.id} note={row.note} onSaved={refresh} />
          </Space>
        </List.Item>
      )}
    />
  );
}
