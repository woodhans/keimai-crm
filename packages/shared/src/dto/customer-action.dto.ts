/**
 * /customers/{id}/claim|assign|recycle 的请求/响应契约（B1 补充，不修改既有契约）。
 * version 为乐观锁；抢领冲突 40910 / 冷却 40911 / 保有上限 40912 均来自 shared ERROR_CODE。
 */

import { z } from 'zod';

export const customerClaimSchema = z.object({
  /** 客户端传入的 version 必须与库内一致；服务端忽略 body 中的 ownerId。 */
  version: z.number().int().nonnegative(),
});

export const customerAssignSchema = z.object({
  assigneeId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  reason: z.string().max(512).optional(),
});

export const customerRecycleSchema = z.object({
  version: z.number().int().nonnegative(),
  reasonCode: z.string().max(32).optional(),
});

export type CustomerClaimRequest = z.infer<typeof customerClaimSchema>;
export type CustomerAssignRequest = z.infer<typeof customerAssignSchema>;
export type CustomerRecycleRequest = z.infer<typeof customerRecycleSchema>;

/** 三种动作共用同一响应形态：成功后的最新归属与版本。 */
export interface CustomerActionResponse {
  readonly customerId: number;
  readonly ownerId: number | null;
  /** 条件更新成功后 version 必为请求值 + 1。 */
  readonly version: number;
  readonly poolStatus: string;
  readonly action: 'CLAIM' | 'ASSIGN' | 'RECYCLE';
}
