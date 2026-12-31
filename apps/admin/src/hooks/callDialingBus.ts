/**
 * CH-53：call.dialing 事件总线与自动跳转判定（纯逻辑，便于单测）。
 *
 * 由 useWsEvent 在收到 km:event 信封时投递；以 eventId 去重，
 * 避免多页面各自持有 WS 连接时重复触发跳转。
 */

import { EVENT_NAME, ROLE, type CallDialingPayload } from '@keimai/shared';

export interface CallDialingEnvelope {
  readonly eventId: string;
  readonly eventName: typeof EVENT_NAME.CALL_DIALING;
  readonly payload: CallDialingPayload;
}

type CallDialingListener = (envelope: CallDialingEnvelope) => void;
const listeners = new Set<CallDialingListener>();
const seenIds = new Set<string>();

export const AUTO_JUMP_KEY = 'km_auto_jump_on_call';

export function readAutoJump(): boolean {
  try {
    return localStorage.getItem(AUTO_JUMP_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAutoJump(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_JUMP_KEY, enabled ? '1' : '0');
  } catch {
    /* 隐私模式下仅保留默认行为 */
  }
}

/**
 * CH-68：仅「同账号的业务员/主管 PC」+ 开关开启时跳转；
 * ADMIN 绝不跳转，无关联客户（payload.customerId 非法）不跳转。
 */
export function shouldRedirectOnCallDialing(
  payload: CallDialingPayload | undefined,
  currentUserId: number | null,
  autoJump: boolean,
  currentRole?: string | null,
): boolean {
  if (currentRole === ROLE.ADMIN) return false;
  if (payload === undefined || currentUserId === null) return false;
  if (!autoJump) return false;
  if (payload.salesId !== currentUserId) return false;
  return Number.isInteger(payload.customerId) && payload.customerId > 0;
}

export function subscribeCallDialing(listener: CallDialingListener): () => void {
  listeners.add(listener);
  return (): void => {
    listeners.delete(listener);
  };
}

export function emitCallDialing(raw: unknown): void {
  const envelope = raw as Partial<CallDialingEnvelope> | null;
  const eventId = envelope?.eventId;
  if (typeof eventId !== 'string' || eventId.length === 0) return;
  if (seenIds.has(eventId)) return;
  seenIds.add(eventId);
  if (seenIds.size > 200) seenIds.clear();
  for (const listener of listeners) listener(envelope as CallDialingEnvelope);
}
