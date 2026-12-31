/**
 * B1 WS 刷新钩子 —— 全站唯一的被动刷新入口（MVP MR-26：零周期轮询）。
 * 事件名取自 shared EVENT_NAME 单一来源；事件驱动调用 onEvent 触发查询失效。
 *
 * ★ 后端网关把整个事件信封以**固定名** `SOCKET_EVENT_NAME`（'km:event'）广播，
 *   信封里的 `eventName` 才是业务事件名（EVENT_NAME.*）。故这里只订阅一次固定名，
 *   再按信封的 eventName 分发 —— 否则前端订阅的 `customer.claimed` 等名字
 *   永远等不到（后端从未以这些名字 emit）。
 */

import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { EVENT_NAME, SOCKET_EVENT_NAME } from '@keimai/shared';
import { useAuthStore } from '../stores/auth';
import { emitCallDialing } from './callDialingBus';

/** 客户端关心的业务事件（只读刷新，不发起任何写操作）。 */
const REFRESH_EVENTS: readonly string[] = [
  /** CH-53：同账号 PC 跳转详情后同步刷新客户列表。 */
  EVENT_NAME.CALL_DIALING,
  EVENT_NAME.IMPORT_FINISHED,
  EVENT_NAME.CUSTOMER_CLAIMED,
  EVENT_NAME.CUSTOMER_REASSIGNED,
  EVENT_NAME.CUSTOMER_RECLAIMED,
  EVENT_NAME.POOL_RETURNED,
  EVENT_NAME.TASK_ASSIGNED,
  /** B2：回流 / 标签 / 跟进相关事件。 */
  EVENT_NAME.TAG_BIZ_CHANGED,
  EVENT_NAME.TAG_DICT_CHANGED,
  EVENT_NAME.FOLLOW_UP_CREATED,
  /** B6：看板 / 绩效 / 模板相关事件。 */
  EVENT_NAME.DASHBOARD_INCREMENT,
  EVENT_NAME.PERFORMANCE_SETTLED,
  EVENT_NAME.PERFORMANCE_RULE_CHANGED,
  EVENT_NAME.TEMPLATE_CHANGED,
  EVENT_NAME.TEMPLATE_OWNERSHIP_TRANSFERRED,
];

/** 后端 WS 网关的 socket.io 命名空间（apps/api events.gateway.ts 的 @WebSocketGateway）。 */
const WS_NAMESPACE = 'km';

/**
 * 为 socket.io URL 追加命名空间 `/km`。
 *
 * ★ socket.io-client v4 的**命名空间由 URI 的 pathname 决定**
 *   （`lookup()` 末尾 `io.socket(parsed.path, opts)`；`opts.path` 是 engine.io 的
 *   传输路径、默认 `/socket.io`，与命名空间无关）。⇒ 想加入 `/km` 命名空间
 *   **只能**改 URL 的 pathname；写 `opts.namespace` 会被**静默忽略**（不报错、也不生效）。
 *
 * ★ 幂等：URL 已含 `/km` 时不能变 `/km/km`；末尾 `/` 先去掉。
 * ★ 剥离 pathname：base 若带路径（如 `https://host/ws/`），命名空间会变成 `/ws/km`
 *   与服务端 `/km` 不匹配 ⇒ 追加前先只保留 origin，使命名空间**恒为 `/km`**。
 */
export function withNamespace(url: string, namespace: string): string {
  const origin = url.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/]+).*$/i, '$1');
  const base = origin.replace(/\/+$/, '');
  const ns = namespace.replace(/^\/+/, '');
  if (base.endsWith(`/${ns}`)) return base;
  return `${base}/${ns}`;
}

/**
 * 构造固定名 `km:event` 的信封处理器（纯函数，便于单测）：
 * 只分发 REFRESH_EVENTS 白名单事件；call.dialing 额外投递给自动跳转总线。
 */
export function createEnvelopeHandler(
  onEvent: (eventName: string) => void,
): (raw: unknown) => void {
  return (raw: unknown): void => {
    if (typeof raw !== 'object' || raw === null) return;
    const eventName = (raw as { eventName?: unknown }).eventName;
    if (typeof eventName !== 'string') return;
    if (!REFRESH_EVENTS.includes(eventName)) return;
    onEvent(eventName);
    // CH-66：前端二次校验 scope，只有「拨号人本人」的 call.dialing 才投递跳转总线。
    if (eventName === EVENT_NAME.CALL_DIALING) {
      const scope = (raw as { scope?: unknown }).scope;
      const currentUserId = useAuthStore.getState().user?.id ?? null;
      const scopedToMe =
        typeof scope === 'object' &&
        scope !== null &&
        (scope as { type?: unknown }).type === 'USER' &&
        (scope as { id?: unknown }).id === currentUserId;
      if (scopedToMe) emitCallDialing(raw);
    }
  };
}

export function useWsEvent(onEvent: (eventName: string) => void): void {
  // CH-52 / issues/013：订阅 accessToken 变化，登录/刷新/登出后立即断开旧连接并用新 token 重连。
  const token = useAuthStore((state) => state.accessToken);

  useEffect((): (() => void) | undefined => {
    if (token === null || token.length === 0) return undefined;

    const url: string =
      (import.meta.env.VITE_WS_URL as string | undefined) ?? window.location.origin;
    const socket = io(withNamespace(url, WS_NAMESPACE), {
      auth: { token },
      transports: ['websocket'],
      autoConnect: true,
    });

    // 只订阅固定事件名一次，再按信封的 eventName 分发到业务事件。
    const handleEnvelope = createEnvelopeHandler(onEvent);

    socket.on(SOCKET_EVENT_NAME, handleEnvelope);

    return (): void => {
      socket.off(SOCKET_EVENT_NAME, handleEnvelope);
      socket.disconnect();
    };
  }, [onEvent, token]);
}
