/**
 * zustand 认证状态（B1）。token 与角色落 localStorage，
 * api/client.ts 的请求拦截器从 AUTH_TOKEN_KEY 读取 access token（不产生循环依赖）。
 */

import { create } from 'zustand';
import { ROLE, ROLE_DATA_SCOPE, type DataScope, type Role } from '@keimai/shared';

export const AUTH_TOKEN_KEY = 'km_access_token';
export const AUTH_REFRESH_KEY = 'km_refresh_token';
export const REMEMBER_ACCOUNT_KEY = 'km_remember_account';
export const REMEMBER_PASSWORD_KEY = 'km_remember_password';
export const REMEMBER_FLAG_KEY = 'km_remember_enabled';

export interface RememberedCredentials {
  readonly account: string;
  readonly password: string;
  readonly remember: boolean;
}

/** CH-67：记住账号密码（默认勾选），下次登录免输入；手动登出只清 token、不清凭据。 */
export function readRememberedCredentials(): RememberedCredentials {
  return {
    account: readStored(REMEMBER_ACCOUNT_KEY) ?? '',
    password: readStored(REMEMBER_PASSWORD_KEY) ?? '',
    remember: readStored(REMEMBER_FLAG_KEY) !== '0',
  };
}

export function saveRememberedCredentials(account: string, password: string): void {
  writeStored(REMEMBER_FLAG_KEY, '1');
  writeStored(REMEMBER_ACCOUNT_KEY, account);
  writeStored(REMEMBER_PASSWORD_KEY, password);
}

export function clearRememberedCredentials(): void {
  writeStored(REMEMBER_FLAG_KEY, '0');
  clearStored(REMEMBER_ACCOUNT_KEY);
  clearStored(REMEMBER_PASSWORD_KEY);
}

export interface AuthUser {
  readonly id: number;
  readonly account: string;
  readonly role: Role;
}

/** 后端登录响应里的 role 是 string；store 内部收敛为 shared 的 Role。 */
export interface AuthSessionInput {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: {
    readonly id: number;
    readonly account: string;
    readonly role: string;
  };
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  role: Role | null;
  dataScope: DataScope | null;
  setSession: (session: AuthSessionInput) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  logout: () => void;
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下不持久化，但内存态照常工作 */
  }
}

function clearStored(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* noop */
  }
}

/** 后端登录响应里 role 是 string；此处收敛为 shared 的 Role 联合类型，未知值降级为 SALES。 */
function toRole(value: string): Role {
  if (value === ROLE.ADMIN) return ROLE.ADMIN;
  if (value === ROLE.SUPERVISOR) return ROLE.SUPERVISOR;
  return ROLE.SALES;
}

/**
 * 从 access token 的 JWT 载荷**同步**恢复会话（角色 + 用户）。
 *
 * ★ 为什么需要：F5 刷新后 role 曾恒为 null —— localStorage 只存了两个 token、
 *   角色不持久化，而 AuthGuard.tsx:24 与 AppShell.tsx:21-24 都按 role 判定，
 *   于是刷新后整条菜单清空、内容区被弹回首页，必须重新登录。
 *
 * ★ 为什么用 JWT 载荷而不是调 POST /auth/refresh：
 *   1. 同步完成，零网络请求、零竞态 —— AuthGuard 的同步判定天然被满足，
 *      不必把它改成异步（那会让 12 个既有页面都要处理 loading 态）。
 *   2. refresh() 会 revoke 旧 tokenId，而 access 与 refresh 共用同一 tokenId
 *      ⇒ 一调 refresh 旧 access token 立即失效，在途并发请求会随机 401。
 *      走同步路径完全绕开该轮换陷阱。
 *
 * ★ 安全边界：载荷里的 role 不可全信 —— 必须经 toRole() 收敛，
 *   未知值一律降级 SALES，绝不因载荷异常放大权限。
 *
 * 注意：token 过期时载荷仍可解（JWT 载荷不加密），但 token 本身已失效，
 *   此时 API 请求会返回 40101；过期后的自动续期属独立任务，不在本函数范围。
 */
export function readSessionFromToken(token: string | null): { user: AuthUser; role: Role } | null {
  if (token === null || token.length === 0) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const segment = parts[1];
  if (segment === undefined || segment.length === 0) return null;
  try {
    // base64url → base64：'-'→'+'、'_'→'/'，再补足 padding。
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    // 浏览器无 Buffer 时用 atob；Node（单测）用 Buffer。两者都产出 latin1 字节串。
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(padded, 'base64').toString('utf8')
        : decodeURIComponent(
            Array.from(atob(padded))
              .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
              .join(''),
          );
    const payload: unknown = JSON.parse(json);
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    // 只认 access 类型 —— refresh token 的载荷同样带 role，误用会导致拿到长有效期令牌。
    if (record['type'] !== 'access') return null;
    const rawRole = record['role'];
    const rawAccount = record['account'];
    const rawSub = record['sub'];
    if (typeof rawRole !== 'string' || typeof rawAccount !== 'string') return null;
    if (typeof rawSub !== 'number' || !Number.isInteger(rawSub)) return null;
    const role = toRole(rawRole);
    return {
      user: { id: rawSub, account: rawAccount, role },
      role,
    };
  } catch {
    return null;
  }
}

const storedToken: string | null = readStored(AUTH_TOKEN_KEY);
const storedRefresh: string | null = readStored(AUTH_REFRESH_KEY);

/** F5 后从 token 同步恢复的会话；token 缺失或损坏时为 null。 */
const restoredSession = readSessionFromToken(storedToken);

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: storedToken,
  refreshToken: storedRefresh,
  user: restoredSession === null ? null : restoredSession.user,
  role: restoredSession === null ? null : restoredSession.role,
  // dataScope 必须按实际角色取（此前硬编码 SELF ⇒ ADMIN 刷新后也显示 SELF）。
  dataScope: restoredSession === null ? null : ROLE_DATA_SCOPE[restoredSession.role],
  setSession: (session: AuthSessionInput): void => {
    const role: Role = toRole(session.user.role);
    writeStored(AUTH_TOKEN_KEY, session.accessToken);
    writeStored(AUTH_REFRESH_KEY, session.refreshToken);
    set({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      user: { ...session.user, role },
      role,
      dataScope: ROLE_DATA_SCOPE[role],
    });
  },
  setTokens: (accessToken: string, refreshToken: string): void => {
    writeStored(AUTH_TOKEN_KEY, accessToken);
    writeStored(AUTH_REFRESH_KEY, refreshToken);
    set({ accessToken, refreshToken });
  },
  logout: (): void => {
    clearStored(AUTH_TOKEN_KEY);
    clearStored(AUTH_REFRESH_KEY);
    set({ accessToken: null, refreshToken: null, user: null, role: null, dataScope: null });
  },
}));
