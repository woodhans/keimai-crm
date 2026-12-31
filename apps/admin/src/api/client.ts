/**
 * B1 前端 API 客户端。
 * 统一响应 {code,message,data}：code=0 成功，非 0 一律抛 BizError，
 * 文案取自 shared errorMessage()（单一来源，不在此重复硬编码错误文案）。
 */

import axios, {
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { APP_CONTRACT, ERROR_CODE, errorMessage } from '@keimai/shared';
import { AUTH_REFRESH_KEY, AUTH_TOKEN_KEY, useAuthStore } from '../stores/auth';

/**
 * CH-30：会话失效（业务码 40101 / 真实 HTTP 401）自动跳登录页。
 *
 * ★ 关键边界：登录接口 `/auth/login` 密码错误本身就返回 40101（UNAUTHORIZED）。
 *   若不排除，用户在登录页输错密码会触发"跳转登录页"，丢失 message.error 提示且白刷一次。
 * ★ 并发兜底：一个 401 会清会话并整页跳转，多个在途请求同时 401 只处理一次。
 */
let authRedirecting = false;

/** 纯判定函数（便于单测）：登录接口不跳、已在登录页不跳，其余 401 跳。 */
export function shouldRedirectToLogin(requestUrl?: string, currentPath?: string): boolean {
  const url = requestUrl ?? '';
  if (url.includes('/auth/login')) return false;
  const path = currentPath ?? '';
  return !path.endsWith('/login');
}

function handleUnauthorized(requestUrl?: string): void {
  if (authRedirecting) return;
  const currentPath = typeof window === 'undefined' ? '' : window.location.pathname;
  if (!shouldRedirectToLogin(requestUrl, currentPath)) return;
  authRedirecting = true;
  // 清 token + zustand 会话；整页 replace 让 store 按空 token 重新初始化。
  useAuthStore.getState().logout();
  if (typeof window !== 'undefined') {
    // replace 而非 href：避免用户点"返回"又回到需要登录的页面形成循环。
    window.location.replace('/login');
  }
}

export interface ApiEnvelope<T> {
  readonly code: number;
  readonly message: string;
  readonly data: T | null;
}

export class BizError extends Error {
  readonly code: number;

  public constructor(code: number, message: string) {
    super(message);
    this.name = 'BizError';
    this.code = code;
  }
}

const rawBase: string = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
const base: string = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase;

/**  axios 实例：baseURL = 可选宿主 + shared 全局前缀。 */
export const api: AxiosInstance = axios.create({
  baseURL: `${base}${APP_CONTRACT.GLOBAL_PREFIX}`,
  timeout: 15000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig): InternalAxiosRequestConfig => {
  const token: string | null = localStorage.getItem(AUTH_TOKEN_KEY);
  if (token !== null && token.length > 0) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

interface LoginEnvelope {
  readonly code: number;
  readonly data: {
    readonly accessToken: string;
    readonly refreshToken: string;
    readonly expiresIn: number;
    readonly user: { readonly id: number; readonly account: string; readonly role: string };
  } | null;
}

let refreshInFlight: Promise<string | null> | null = null;

/** CH-67：绕过 api 拦截器刷新令牌；并发 401 共用一次刷新，避免旋转竞态互相踢下线。 */
async function refreshAccessToken(): Promise<string | null> {
  const refreshToken =
    typeof localStorage === 'undefined' ? null : localStorage.getItem(AUTH_REFRESH_KEY);
  if (refreshToken === null || refreshToken.length === 0) return null;
  try {
    const response = await axios.post<LoginEnvelope>(
      `${base}${APP_CONTRACT.GLOBAL_PREFIX}/auth/refresh`,
      { refreshToken },
      { timeout: 15_000 },
    );
    const body = response.data;
    if (body.code === ERROR_CODE.OK && body.data !== null) {
      useAuthStore.getState().setTokens(body.data.accessToken, body.data.refreshToken);
      return body.data.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

function refreshOnce(): Promise<string | null> {
  if (refreshInFlight === null) {
    refreshInFlight = refreshAccessToken().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/** 解析 access JWT 的 exp（秒）；解析失败返回 0，触发保守刷新。 */
export function accessTokenExpiryMs(token: string | null): number {
  if (token === null || token.length === 0) return 0;
  const parts = token.split('.');
  if (parts.length !== 3) return 0;
  try {
    const segment = parts[1]?.replace(/-/g, '+').replace(/_/g, '/') ?? '';
    const padded = segment + '='.repeat((4 - (segment.length % 4)) % 4);
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(padded, 'base64').toString('utf8')
        : decodeURIComponent(
            Array.from(atob(padded))
              .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
              .join(''),
          );
    const payload = JSON.parse(json) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/** CH-67：PC 端后台主动续期（每 5 分钟 + 窗口聚焦），避免 token 过期被动登出。 */
export function startTokenKeepAlive(): void {
  const tick = (): void => {
    const token = useAuthStore.getState().accessToken;
    if (token === null || token.length === 0) return;
    const exp = accessTokenExpiryMs(token);
    if (exp === 0 || exp - Date.now() < 10 * 60 * 1000) void refreshOnce();
  };
  window.setInterval(tick, 5 * 60 * 1000);
  window.addEventListener('focus', tick);
  tick();
}

/** 401/40101 时先刷新令牌并重试原请求一次；刷新失败再跳登录页。 */
async function recoverUnauthorized(
  config: InternalAxiosRequestConfig | undefined,
): Promise<AxiosResponse<ApiEnvelope<unknown>> | null> {
  const url = config?.url ?? '';
  if (config === undefined || !shouldRedirectToLogin(url, typeof window === 'undefined' ? '' : window.location.pathname)) {
    return null;
  }
  if (url.includes('/auth/refresh')) return null;
  const token = await refreshOnce();
  if (token === null) {
    handleUnauthorized(url);
    return null;
  }
  config.headers = config.headers ?? {};
  (config.headers as Record<string, unknown>).Authorization = `Bearer ${token}`;
  return api(config);
}

api.interceptors.response.use(
  async (response: AxiosResponse<ApiEnvelope<unknown>>): Promise<AxiosResponse<ApiEnvelope<unknown>>> => {
    const body: ApiEnvelope<unknown> | null | undefined = response.data;
    if (body === null || body === undefined || typeof body.code !== 'number') {
      throw new BizError(ERROR_CODE.INTERNAL_ERROR, 'Invalid API response envelope');
    }
    if (body.code === ERROR_CODE.UNAUTHORIZED) {
      const recovered = await recoverUnauthorized(response.config);
      if (recovered !== null) return recovered;
      throw new BizError(body.code, body.message || errorMessage(body.code));
    }
    if (body.code !== ERROR_CODE.OK) {
      throw new BizError(body.code, body.message || errorMessage(body.code));
    }
    return response;
  },
  async (error: unknown): Promise<AxiosResponse<ApiEnvelope<unknown>>> => {
    const ax = error as {
      response?: { status?: number; data?: { code?: number; message?: string } };
      config?: InternalAxiosRequestConfig;
      message?: string;
    } | null;
    const code: number | undefined = ax?.response?.data?.code;
    if (ax?.response?.status === 401 || code === ERROR_CODE.UNAUTHORIZED) {
      const recovered = await recoverUnauthorized(ax?.config);
      if (recovered !== null) return recovered;
      handleUnauthorized(ax?.config?.url);
      throw new BizError(
        ERROR_CODE.UNAUTHORIZED,
        ax?.response?.data?.message ?? errorMessage(ERROR_CODE.UNAUTHORIZED),
      );
    }
    if (typeof code === 'number' && code !== ERROR_CODE.OK) {
      throw new BizError(code, ax?.response?.data?.message ?? errorMessage(code));
    }
    throw new BizError(ERROR_CODE.INTERNAL_ERROR, ax?.message ?? 'Network error');
  },
);

/** 统一解包：信封的 data 不允许为 null（成功响应的业务数据必在）。 */
function unwrap<T>(response: AxiosResponse<ApiEnvelope<T>>): T {
  const data: T | null = response.data.data;
  if (data === null) {
    throw new BizError(ERROR_CODE.INTERNAL_ERROR, 'API returned null data');
  }
  return data;
}

export async function apiGet<T>(
  url: string,
  params?: Readonly<Record<string, string | number | undefined>>,
): Promise<T> {
  return unwrap(await api.get<ApiEnvelope<T>>(url, { params }));
}

/** 业务上允许 data=null 的 GET（如 /performance/my 无记录、附件不存在）。 */
export async function apiGetNullable<T>(
  url: string,
  params?: Readonly<Record<string, string | number | undefined>>,
): Promise<T | null> {
  const response: AxiosResponse<ApiEnvelope<T>> = await api.get<ApiEnvelope<T>>(url, { params });
  return response.data.data;
}

/** CH-56：读取二进制资源（如通话录音），由请求拦截器自动附带 Bearer token。 */
export async function apiGetBlob(url: string): Promise<Blob> {
  const response = await api.get<Blob>(url, { responseType: 'blob' });
  return response.data;
}

export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return unwrap(await api.post<ApiEnvelope<T>>(url, body ?? {}));
}

/** CH-62：长耗时接口（客户 Excel 导入）专用：仅此处放宽 15s 全局超时到 5 分钟。 */
export async function apiPostLong<T>(
  url: string,
  body?: unknown,
  timeoutMs = 300_000,
): Promise<T> {
  return unwrap(await api.post<ApiEnvelope<T>>(url, body ?? {}, { timeout: timeoutMs }));
}

/** 后端返回 void 时信封 data 为 null，不能再走 unwrap。 */
export async function apiPostVoid(url: string, body?: unknown): Promise<void> {
  await api.post<ApiEnvelope<unknown>>(url, body ?? {});
}

export async function apiPut<T>(url: string, body?: unknown): Promise<T> {
  return unwrap(await api.put<ApiEnvelope<T>>(url, body ?? {}));
}

export async function apiDelete(
  url: string,
  params?: Readonly<Record<string, string | number>>,
): Promise<void> {
  await api.delete<ApiEnvelope<unknown>>(url, { params });
}
