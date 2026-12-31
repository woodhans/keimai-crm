/**
 * CH-56：同账号 APP 拨号 → PC 自动跳转公共池客户详情。
 *
 * 依赖 useWsEvent 的全局订阅（零新增 socket）；只响应 payload.salesId === 当前登录用户，
 * 且受「拨号自动跳转」开关控制（默认开启）。判定逻辑见 callDialingBus.ts。
 */

import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import {
  readAutoJump,
  shouldRedirectOnCallDialing,
  subscribeCallDialing,
} from './callDialingBus';

export function useCallDialingRedirect(): void {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const role = useAuthStore((state) => state.role);

  useEffect(() => {
    // CH-68：管理员 PC 不订阅自动跳转，彻底杜绝管理员被拨号事件带偏。
    if (user === null || role === 'ADMIN') return undefined;
    return subscribeCallDialing((envelope) => {
      if (
        !shouldRedirectOnCallDialing(
          envelope.payload,
          user.id,
          readAutoJump(),
          role,
        )
      ) {
        return;
      }
      navigate(`/pool?open=${envelope.payload.customerId}`);
    });
  }, [navigate, user, role]);
}
