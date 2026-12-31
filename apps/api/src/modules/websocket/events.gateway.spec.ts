/** CH-52 / issues/013：WS 握手鉴权与房间隔离回归用例。 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE, SOCKET_EVENT_NAME } from '@keimai/shared';
import { EventsGateway } from './events.gateway';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';

function makeClient(token?: string, header?: string) {
  return {
    handshake: {
      auth: token === undefined ? {} : { token },
      headers: header === undefined ? {} : { authorization: header },
    },
    data: {} as Record<string, unknown>,
    join: vi.fn(),
    disconnect: vi.fn(),
  };
}

function makeServer() {
  const rooms = new Map<string, { emit: ReturnType<typeof vi.fn> }>();
  const emit = vi.fn();
  const broadcaster = {
    to: vi.fn((room: string) => {
      if (!rooms.has(room)) rooms.set(room, { emit: vi.fn() });
      return broadcaster;
    }),
    emit,
  };
  return { to: broadcaster.to, emit, rooms };
}

const salesUser: AuthenticatedUser = {
  id: 4,
  account: 'chen_cy',
  role: ROLE.SALES,
  supervisorId: 11,
  tokenId: 't-sales',
};

describe('EventsGateway 握手鉴权与房间隔离', () => {
  let gateway: EventsGateway;
  let verify: ReturnType<typeof vi.fn>;
  let users: { findOne: ReturnType<typeof vi.fn>; find: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    verify = vi.fn().mockResolvedValue(salesUser);
    users = {
      findOne: vi.fn().mockResolvedValue({ id: 4, deptId: 2 }),
      find: vi.fn().mockResolvedValue([]),
    };
    gateway = new EventsGateway(
      { subscribe: vi.fn() } as never,
      { verifyAccessToken: verify } as never,
      users as never,
    );
  });

  it('无 token 连接被拒且不加入房间', async () => {
    const client = makeClient();
    await gateway.handleConnection(client as never);
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
  });

  it('伪造/已登出 token 被拒（verifyAccessToken 返回 null）', async () => {
    verify.mockResolvedValue(null);
    const client = makeClient('bad-token');
    await gateway.handleConnection(client as never);
    expect(verify).toHaveBeenCalledWith('bad-token');
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
  });

  it('支持 Authorization: Bearer 头并写入 client.data.user', async () => {
    const client = makeClient(undefined, 'Bearer header-token');
    await gateway.handleConnection(client as never);
    expect(verify).toHaveBeenCalledWith('header-token');
    expect(client.data.user).toBe(salesUser);
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('SALES 仅加入 global + 本人 + 本人角色 + 部门房间', async () => {
    const client = makeClient('ok');
    await gateway.handleConnection(client as never);
    expect(client.join.mock.calls.map((c) => c[0]).sort()).toEqual(
      ['dept:2', 'global', 'role:SALES', 'user:4'].sort(),
    );
  });

  it('SUPERVISOR 额外加入全部下属的 user:<id> 房间', async () => {
    verify.mockResolvedValue({ ...salesUser, id: 11, role: ROLE.SUPERVISOR, supervisorId: null });
    users.findOne.mockResolvedValue({ id: 11, deptId: 3 });
    users.find.mockResolvedValue([{ id: 4 }, { id: 5 }]);
    const client = makeClient('ok');
    await gateway.handleConnection(client as never);
    expect(users.find).toHaveBeenCalledWith({
      where: { supervisorId: 11 },
      select: { id: true },
    });
    expect(client.join.mock.calls.map((c) => c[0]).sort()).toEqual(
      ['dept:3', 'global', 'role:SUPERVISOR', 'user:11', 'user:4', 'user:5'].sort(),
    );
  });

  it('ADMIN 加入 role:ADMIN 接收全量定向事件', async () => {
    verify.mockResolvedValue({ ...salesUser, id: 1, role: ROLE.ADMIN, supervisorId: null });
    users.findOne.mockResolvedValue({ id: 1, deptId: null });
    const client = makeClient('ok');
    await gateway.handleConnection(client as never);
    expect(client.join.mock.calls.map((c) => c[0]).sort()).toEqual(
      ['global', 'role:ADMIN', 'user:1'].sort(),
    );
  });
});

describe('EventsGateway 定向扇出', () => {
  let gateway: EventsGateway;
  let server: ReturnType<typeof makeServer>;

  beforeEach(() => {
    gateway = new EventsGateway(
      { subscribe: vi.fn() } as never,
      { verifyAccessToken: vi.fn() } as never,
      { findOne: vi.fn(), find: vi.fn() } as never,
    );
    server = makeServer();
    (gateway as unknown as { server: unknown }).server = server;
  });

  it('GLOBAL 事件只向 global 房间投递', () => {
    const envelope = { eventName: 'template.changed', scope: { type: 'GLOBAL', id: 0 } };
    gateway.fanout(JSON.stringify(envelope));
    expect(server.to.mock.calls.map((c) => c[0])).toEqual(['global']);
    expect(server.emit).toHaveBeenCalledWith(SOCKET_EVENT_NAME, envelope);
  });

  it('USER 事件只向目标用户房间与 ADMIN 房间投递', () => {
    const envelope = { eventName: 'customer.claimed', scope: { type: 'USER', id: 4 } };
    gateway.fanout(JSON.stringify(envelope));
    expect(server.to.mock.calls.map((c) => c[0]).sort()).toEqual(['role:ADMIN', 'user:4'].sort());
    expect(server.rooms.get('user:5')).toBeUndefined();
  });

  it('CH-66 call.dialing 只投给拨号人本人房间，ADMIN 与其他账号均不接收', () => {
    const envelope = { eventName: 'call.dialing', scope: { type: 'USER', id: 4 } };
    gateway.fanout(JSON.stringify(envelope));
    expect(server.to.mock.calls.map((c) => c[0])).toEqual(['user:4']);
  });

  it('DEPT 事件只向目标部门房间与 ADMIN 房间投递', () => {
    const envelope = { eventName: 'dashboard.increment', scope: { type: 'DEPT', id: 2 } };
    gateway.fanout(JSON.stringify(envelope));
    expect(server.to.mock.calls.map((c) => c[0]).sort()).toEqual(['dept:2', 'role:ADMIN'].sort());
  });

  it('非法 scope / 畸形报文直接丢弃，绝不全局广播', () => {
    gateway.fanout('not-json');
    gateway.fanout(JSON.stringify({ eventName: 'call.dialing' }));
    gateway.fanout(JSON.stringify({ eventName: 'call.dialing', scope: { type: 'UNKNOWN', id: 1 } }));
    expect(server.to).not.toHaveBeenCalled();
  });
});
