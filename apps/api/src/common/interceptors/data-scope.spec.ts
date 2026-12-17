/** DataScope 三角色矩阵 + 明文手机号仅 ADMIN。纯函数，无 Nest/DB 依赖。 */

import { describe, expect, it } from 'vitest';
import { of } from 'rxjs';
import { DATA_SCOPE, ROLE, type Role } from '@keimai/shared';
import {
  canReadPlainPhone,
  dataScopeFor,
  DataScopeInterceptor,
  type ScopedRequest,
} from './data-scope.interceptor';

/** ExecutionContext mock：switchToHttp 取请求，另提供 getHandler/getClass。 */
function ctxMock(request: ScopedRequest): never {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
  } as never;
}

/** Reflector stub：只关心 getAllAndOverride 的返回值（true=@Public / undefined=非公开）。 */
function reflectorStub(publicMeta: boolean | undefined): never {
  return {
    getAllAndOverride: () => publicMeta,
  } as never;
}

describe('DataScope 三角色矩阵', () => {
  const cases: ReadonlyArray<readonly [Role, string, number | null]> = [
    [ROLE.SALES, DATA_SCOPE.SELF, 42],
    [ROLE.SUPERVISOR, DATA_SCOPE.SUPERVISED, 42],
    [ROLE.ADMIN, DATA_SCOPE.ALL, null],
  ];

  it.each(cases)('%s → %s', (role, expectedScope, expectedOwnerId) => {
    const clause = dataScopeFor(role, 42);
    expect(clause.scope).toBe(expectedScope);
    expect(clause.ownerId).toBe(expectedOwnerId);
    if (expectedScope === DATA_SCOPE.ALL) {
      expect(clause.sql).toBe('1 = 1');
    } else {
      expect(clause.sql).toContain(':me');
    }
  });

  it('SALES 只能看本人 owner_id（别名由 service 的 scoped() 添加）', () => {
    expect(dataScopeFor(ROLE.SALES, 7).sql).toBe('owner_id = :me');
  });

  it('SUPERVISOR 走 sys_user.supervisor_id 子查询，不穿透全部', () => {
    const sql = dataScopeFor(ROLE.SUPERVISOR, 7).sql;
    expect(sql).toContain('sys_user');
    expect(sql).toContain('supervisor_id = :me');
    expect(sql).not.toBe('1 = 1');
  });

  /**
   * 回归：主管可在 APP 抢领客户，客户 owner_id 落主管本人名下。
   * 若 SUPERVISED 只取下属，会导致主管抢领的客户在「我的客户」里永远看不到。
   */
  it('SUPERVISOR 范围含本人名下（owner_id = :me）', () => {
    const sql = dataScopeFor(ROLE.SUPERVISOR, 7).sql;
    expect(sql).toContain('owner_id = :me');
    // OR 必须被括号包裹，避免与 scoped() 拼出的其它 AND 条件发生优先级串扰
    expect(sql.startsWith('(') && sql.endsWith(')')).toBe(true);
  });

  it('ADMIN 全量且 ownerId 为 null', () => {
    const clause = dataScopeFor(ROLE.ADMIN, 7);
    expect(clause.sql).toBe('1 = 1');
    expect(clause.ownerId).toBeNull();
  });

  it('前端传 ownerId 一律忽略：拦截器删除 body/query 中的范围字段', () => {
    const request: ScopedRequest = {
      user: { id: 1, account: 'a', role: ROLE.SALES, supervisorId: null, tokenId: 't' },
      headers: {},
      body: { ownerId: 999, owner_id: 999, name: 'x' },
      query: { ownerId: 999, owner_id: 999, page: '1' },
      params: {},
    };
    const interceptor = new DataScopeInterceptor(reflectorStub(undefined));
    const next = { handle: () => of({}) };
    interceptor.intercept(ctxMock(request), next as never).subscribe();
    expect(request.body).toEqual({ name: 'x' });
    expect(request.query).toEqual({ page: '1' });
    expect(request.dataScope?.ownerId).toBe(1);
  });

  /**
   * 回归：@Public() 端点（登录/刷新/nonce/health）没有认证用户。
   * 拦截器不像 Guard 那样自动识别 @Public()，若不显式放行，
   * 登录接口会永远返回 40101（服务端真实启动时暴露过的缺陷）。
   */
  it('@Public 端点放行：无 request.user 也不抛 401，且不设 dataScope', () => {
    const request: ScopedRequest = {
      headers: {},
      body: { account: 'admin', password: 'x' },
      query: {},
      params: {},
    };
    const interceptor = new DataScopeInterceptor(reflectorStub(true));
    const next = { handle: () => of({}) };
    interceptor.intercept(ctxMock(request), next as never).subscribe();
    expect(request.dataScope).toBeUndefined();
  });

  it('非 @Public 端点且无 request.user 时抛 401（未认证访问受保护接口）', () => {
    const request: ScopedRequest = { headers: {}, body: {}, query: {}, params: {} };
    const interceptor = new DataScopeInterceptor(reflectorStub(undefined));
    const next = { handle: () => of({}) };
    expect(() => interceptor.intercept(ctxMock(request), next as never)).toThrow();
  });
});

describe('明文手机号权限', () => {
  it('仅 ADMIN 可见', () => {
    expect(canReadPlainPhone(ROLE.ADMIN)).toBe(true);
    expect(canReadPlainPhone(ROLE.SUPERVISOR)).toBe(false);
    expect(canReadPlainPhone(ROLE.SALES)).toBe(false);
  });
});
