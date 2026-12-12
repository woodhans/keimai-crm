/**
 * GET /api/v1/logs 日志只读封装（后端 modules/user/log.controller.ts，#54 补齐）。
 * 复用 api/client.ts 的 apiGet：{code,message,data} 解包 + code!==0 抛 BizError。
 * RBAC：ADMIN 全量 / SUPERVISOR 所辖，SALES 由路由 meta 拦在页外。
 * TODO: LogItem 目前只在后端 operation-log.entity.ts，待进入 shared 后改 import type。
 */

import { apiGet } from './client';
import type { Paginated } from '@keimai/shared';

export interface LogQuery {
  readonly userId?: number;
  readonly action?: string;
  readonly target?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
  /** CH-25 分页参数。 */
  readonly page?: number;
  readonly pageSize?: number;
}

/**
 * 后端返回 TypeORM 实体（JS 属性 camelCase），字段名同时兼容 DB 列名形态，
 * 避免与契约文档里的 user_id / created_at 写法产生展示差异。
 */
export interface LogItem {
  readonly id: number;
  readonly userId?: number | null;
  readonly user_id?: number | null;
  readonly action: string | null;
  readonly target: string | null;
  readonly detail: Record<string, unknown> | null;
  readonly ip: string | null;
  readonly createdAt?: string;
  readonly created_at?: string;
}

export function listLogs(query: LogQuery = {}): Promise<readonly LogItem[]> {
  return apiGet<readonly LogItem[]>('/logs', { ...query });
}

/** CH-25 服务端分页。 */
export function listLogsPaged(query: LogQuery): Promise<Paginated<LogItem>> {
  return apiGet<Paginated<LogItem>>('/logs', { ...query });
}