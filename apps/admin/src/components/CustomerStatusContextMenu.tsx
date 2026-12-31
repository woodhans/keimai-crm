/**
 * CH-73：客户列表右键状态标记菜单（客户资料页 / 公共池页共用）。
 * 八态全部可标记，每项用对应浅色背景区分。
 */

import { Menu, Typography } from 'antd';
import { useEffect, type ReactElement } from 'react';
import { STATUS_META } from './CustomerDetailDrawer';

export interface StatusMenuTarget {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

interface Props {
  readonly target: StatusMenuTarget | null;
  readonly onClose: () => void;
  readonly onSelect: (customerId: number, status: string) => void;
}

export function CustomerStatusContextMenu({ target, onClose, onSelect }: Props): ReactElement | null {
  useEffect(() => {
    if (target === null) return undefined;
    const close = (): void => onClose();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [target, onClose]);

  if (target === null) return null;

  const left = Math.min(target.x, window.innerWidth - 180);
  const top = Math.min(target.y, window.innerHeight - 360);

  return (
    <div
      style={{
        position: 'fixed',
        left,
        top,
        zIndex: 2000,
        background: '#FFFFFF',
        borderRadius: 8,
        boxShadow: '0 4px 16px rgba(0,0,0,0.14)',
        border: '1px solid #E5E7EB',
        minWidth: 168,
      }}
      onClick={(event): void => event.stopPropagation()}
      onContextMenu={(event): void => event.preventDefault()}
    >
      <Typography.Text type="secondary" style={{ display: 'block', padding: '8px 12px 4px', fontSize: 12 }}>
        标记「{target.name}」状态
      </Typography.Text>
      <Menu
        mode="vertical"
        selectable={false}
        items={[...STATUS_META.entries()].map(([status, meta]) => ({
          key: status,
          label: (
            <span
              style={{
                display: 'inline-block',
                width: '100%',
                background: meta.bg,
                padding: '2px 8px',
                borderRadius: 4,
              }}
            >
              {meta.label}
            </span>
          ),
        }))}
        onClick={({ key }): void => onSelect(target.id, key)}
      />
    </div>
  );
}
