/**
 * 认证 REST 封装。全局前缀与响应解包由 api/client.ts 统一处理。
 * TODO: LoginResponse / NonceResponse 目前只存在于后端 auth.dto.ts，尚未进入
 * packages/shared；待后端补充后改为 `import type { ... } from '@keimai/shared'`，
 * 本文件禁止自行写入 packages/shared。
 */

import { apiGet, apiPost } from './client';

export interface LoginResponse {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly user: {
    readonly id: number;
    readonly account: string;
    readonly role: string;
  };
}

export interface NonceResponse {
  readonly nonce: string;
  readonly info: string;
  readonly issuedAt: string;
}

export function login(account: string, password: string): Promise<LoginResponse> {
  return apiPost<LoginResponse>('/auth/login', { account, password });
}

export function refresh(refreshToken: string): Promise<LoginResponse> {
  return apiPost<LoginResponse>('/auth/refresh', { refreshToken });
}


export function nonce(): Promise<NonceResponse> {
  return apiGet<NonceResponse>('/auth/nonce');
}
