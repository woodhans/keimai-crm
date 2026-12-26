/** 用户管理 API（KM-PRD-2026-005 / CH-26）。 */

import type { Paginated } from '@keimai/shared';
import { apiGet, apiPost, apiPut } from './client';

export interface UserItem {
  readonly id: number;
  readonly name: string;
  readonly account: string;
  /** CH-29：手机号；未绑定为 null。 */
  readonly phone: string | null;
  /** CH-50：主卡;副卡1;副卡2；未绑定为 null。 */
  readonly simPhones: string | null;
  readonly role: 'ADMIN' | 'SUPERVISOR' | 'SALES';
  readonly status: number;
  readonly supervisorId: number | null;
  readonly supervisorName: string | null;
  readonly createdAt: string;
}

export interface SupervisorOption {
  readonly id: number;
  readonly name: string;
  readonly account: string;
}

export interface UserListParams {
  readonly page?: number;
  readonly pageSize?: number;
  readonly role?: string;
  readonly status?: number;
}

export interface CreateUserInput {
  readonly name: string;
  readonly account: string;
  readonly password: string;
  readonly role: 'SUPERVISOR' | 'SALES';
  readonly supervisorId?: number;
  readonly phone?: string;
  readonly simPhones?: string;
}

export interface UpdateUserInput {
  readonly name?: string;
  readonly role?: 'SUPERVISOR' | 'SALES';
  readonly supervisorId?: number | null;
  readonly status?: number;
  readonly phone?: string;
  readonly simPhones?: string;
}

export function listUsers(params: UserListParams): Promise<Paginated<UserItem>> {
  return apiGet<Paginated<UserItem>>('/users', { ...params });
}

export function getUser(id: number): Promise<UserItem> {
  return apiGet<UserItem>(`/users/${id}`);
}

export function listSupervisors(): Promise<readonly SupervisorOption[]> {
  return apiGet<readonly SupervisorOption[]>('/users/supervisors');
}

export function createUser(input: CreateUserInput): Promise<UserItem> {
  return apiPost<UserItem>('/users', input);
}

export function updateUser(id: number, input: UpdateUserInput): Promise<UserItem> {
  return apiPut<UserItem>(`/users/${id}`, input);
}

export function disableUser(id: number): Promise<unknown> {
  return apiPost(`/users/${id}/disable`, {});
}
