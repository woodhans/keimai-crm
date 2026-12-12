/**
 * 路由 meta：角色单一来源为 shared ROLE，AuthGuard 按 ROLE_PERMISSION_SUPERSET 判定。
 * 页面级门槛用 requiredRole 表达；按钮级写权限在页面内按角色超集判定。
 */

import { ROLE, type Role } from '@keimai/shared';

export interface RouteMeta {
  readonly path: string;
  readonly title: string;
  readonly requiredRole?: Role;
}

export const ROUTE_META: readonly RouteMeta[] = [
  /** 看板：ADMIN 全量 / SUPERVISOR 所辖，SALES 不进此页。 */
  { path: '/', title: '看板', requiredRole: ROLE.SUPERVISOR },
  { path: '/customers', title: '客户', requiredRole: ROLE.SALES },
  { path: '/pool', title: '公共池', requiredRole: ROLE.SALES },
  /** 分配/任务/回收：A/⚠️S（SUPERVISOR 代操作留痕）。 */
  { path: '/tasks', title: '任务', requiredRole: ROLE.SUPERVISOR },
  { path: '/tags', title: '标签', requiredRole: ROLE.SALES },
  { path: '/communications', title: '沟通', requiredRole: ROLE.SALES },
  /** 绩效规则：ADMIN 可写，S/B 只读。 */
  { path: '/performance/rules', title: '绩效规则', requiredRole: ROLE.SALES },
  /** 结算单：版本链只读给 S/B，写操作仅 ADMIN（页面内判定）。 */
  { path: '/performance/results', title: '结算单', requiredRole: ROLE.SALES },
  /** 模板库：A/S 对等写，SALES 只读。 */
  { path: '/templates', title: '模板库', requiredRole: ROLE.SALES },
  { path: '/templates/my', title: '我的模板', requiredRole: ROLE.SALES },
  /** 离职代管处置：ADMIN 独享。 */
  { path: '/templates/custody', title: '离职代管', requiredRole: ROLE.ADMIN },
  /** 操作日志只读：ADMIN 全量 / SUPERVISOR 所辖。 */
  { path: '/logs', title: '日志', requiredRole: ROLE.SUPERVISOR },
  /**
   * CH-26 用户管理：ADMIN 全量（主管+业务员）/ SUPERVISOR 仅所辖业务员。
   * requiredRole=SUPERVISOR ⇒ SALES 菜单不可见、直连被 AuthGuard 打回；
   * 数据范围由后端 GET /users 按角色收窄（服务端口径）。
   */
  { path: '/users', title: '用户管理', requiredRole: ROLE.SUPERVISOR },
  /**
   * CH-29 我的（个人中心）：所有已登录角色可见，刻意不设 requiredRole。
   * 放在 /guide 之前，保持指南条目为数组末位（C8 静态断言）。
   */
  { path: '/me', title: '我的' },
  /**
   * 操作指南（帮助页）：登录即可进入，**刻意不设 requiredRole**。
   *
   * 理由：指南是**说明书**，不是授权边界 —— 内容按章节/块的 roles 精确过滤，
   * 三角色看到的章节不同，但入口本身对所有已登录用户开放。
   * 若设 `requiredRole: ROLE.SALES`，一旦会话恢复失效（role 解析不出），
   * 指南页会随其它受门槛页面一起不可达 —— 而说明书恰恰是兜底指引。
   *
   * ⚠️ 刻意不写 `requiredRole: undefined` —— 静态校验 C8 断言的是**该键不存在**。
   */
  { path: '/guide', title: '操作指南' },
];

export function findRouteMeta(path: string): RouteMeta | undefined {
  return ROUTE_META.find((item) => item.path === path);
}
