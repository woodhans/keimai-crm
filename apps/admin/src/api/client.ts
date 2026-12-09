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
import { AUTH_TOKEN_KEY } from '../stores/auth';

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

api.interceptors.response.use(
  (response: AxiosResponse<ApiEnvelope<unknown>>): AxiosResponse<ApiEnvelope<unknown>> => {
    const body: ApiEnvelope<unknown> | null | undefined = response.data;
    if (body === null || body === undefined || typeof body.code !== 'number') {
      throw new BizError(ERROR_CODE.INTERNAL_ERROR, 'Invalid API response envelope');
    }
    if (body.code !== ERROR_CODE.OK) {
      throw new BizError(body.code, body.message || errorMessage(body.code));
    }
    return response;
  },
  (error: unknown): never => {
    const ax = error as {
      response?: { data?: { code?: number; message?: string } };
      message?: string;
    } | null;
    const code: number | undefined = ax?.response?.data?.code;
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

export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return unwrap(await api.post<ApiEnvelope<T>>(url, body ?? {}));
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
