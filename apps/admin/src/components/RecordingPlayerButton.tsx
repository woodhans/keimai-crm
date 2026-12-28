/** CH-56：通话录音播放按钮（鉴权拉取二进制并转 ObjectURL，关闭时释放）。 */

import { Button, Modal, Space, Typography, message } from 'antd';
import { useEffect, useState, type ReactElement } from 'react';
import { apiGetBlob } from '../api/client';

const { Text } = Typography;

interface RecordingPlayerButtonProps {
  readonly recordingUrl: string | null | undefined;
  readonly title?: string;
  readonly size?: 'small' | 'middle';
}

export function RecordingPlayerButton({
  recordingUrl,
  title = '通话录音',
  size = 'small',
}: RecordingPlayerButtonProps): ReactElement | null {
  const [open, setOpen] = useState<boolean>(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!open || recordingUrl == null || recordingUrl === '') return undefined;
    let cancelled = false;
    let created: string | null = null;
    setLoading(true);
    void apiGetBlob(recordingUrl)
      .then((blob: Blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setObjectUrl(created);
      })
      .catch(() => {
        if (!cancelled) void message.error('录音加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (created !== null) URL.revokeObjectURL(created);
      setObjectUrl(null);
    };
  }, [open, recordingUrl]);

  if (recordingUrl == null || recordingUrl === '') return null;

  return (
    <>
      <Button size={size} type="link" onClick={(): void => setOpen(true)}>
        播放录音
      </Button>
      <Modal
        title={title}
        open={open}
        footer={null}
        onCancel={(): void => setOpen(false)}
        width={460}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          {loading ? (
            <Text type="secondary">录音加载中…</Text>
          ) : objectUrl !== null ? (
            <audio controls src={objectUrl} style={{ width: '100%' }} />
          ) : (
            <Text type="secondary">暂无可播放音频</Text>
          )}
        </Space>
      </Modal>
    </>
  );
}
