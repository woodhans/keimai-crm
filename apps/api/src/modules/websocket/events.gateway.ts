/**
 * WebSocket 网关：握手 JWT 鉴权 + 按角色/用户房间定向扇出（CH-52 / issues/013）。
 *
 * 鉴权复用 JwtAuthGuard.verifyAccessToken（同一 secret / issuer / audience / Redis 黑名单），
 * 禁止另写一套解析；事件仍由 Redis Pub/Sub 'km:events' 进入，固定名 `km:event` 下发。
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { Repository } from 'typeorm';
import { EVENT_CHANNEL, EVENT_NAME, ROLE, SOCKET_EVENT_NAME, type EventScope } from '@keimai/shared';
import { EventBusService } from '../../common/events/event-bus.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { SysUserEntity } from '../user/user.entity';

export { SOCKET_EVENT_NAME };

@Injectable()
@WebSocketGateway({ namespace: '/km', cors: { origin: '*' } })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer() private server: Server | undefined;

  constructor(
    private readonly events: EventBusService,
    private readonly authGuard: JwtAuthGuard,
    @InjectRepository(SysUserEntity) private readonly users: Repository<SysUserEntity>,
  ) {}

  public onModuleInit(): void {
    // 订阅一次；EventBusService 保证只向 EVENT_CHANNEL 订阅。
    void this.events.subscribe((raw: string) => this.fanout(raw));
  }

  /** 握手鉴权：无 token / 伪造 / 已登出（黑名单）一律立即断开。 */
  public async handleConnection(client: Socket): Promise<void> {
    const token = extractToken(client);
    if (token === null) {
      this.reject(client, 'missing access token');
      return;
    }
    const actor = await this.authGuard.verifyAccessToken(token);
    if (actor === null) {
      this.reject(client, 'invalid or revoked access token');
      return;
    }
    client.data.user = actor;
    const rooms = await this.roomsFor(actor);
    for (const room of rooms) void client.join(room);
  }

  public handleDisconnect(_client: Socket): void {
    // Socket.IO 自行回收房间成员，无需定时器或心跳轮询。
  }

  /** 按信封 scope 定向投递；非法 scope 直接丢弃，绝不退化为全局广播。 */
  public fanout(raw: string): void {
    let envelope: unknown;
    try {
      envelope = JSON.parse(raw) as unknown;
    } catch {
      this.logger.warn('discard malformed event envelope');
      return;
    }
    if (typeof envelope !== 'object' || envelope === null) return;
    const scope = (envelope as { scope?: unknown }).scope;
    if (!isValidScope(scope)) {
      this.logger.warn('discard event envelope with invalid scope');
      return;
    }
    const server = this.server;
    if (server === undefined) return;
    switch (scope.type) {
      case 'GLOBAL':
        server.to('global').emit(SOCKET_EVENT_NAME, envelope);
        return;
      case 'USER':
        // CH-66：call.dialing 仅投递给拨号人本人所在房间，绝不广播给 role:ADMIN
        // 或其他账号，避免一个业务员拨号导致所有在线 PC 都跳转客户详情。
        if ((envelope as { eventName?: unknown }).eventName === EVENT_NAME.CALL_DIALING) {
          server.to(`user:${scope.id}`).emit(SOCKET_EVENT_NAME, envelope);
          return;
        }
        // 其余 USER 事件保持 ADMIN 全量可见；个人与主管按 scope 命中。
        server.to(`user:${scope.id}`).to('role:ADMIN').emit(SOCKET_EVENT_NAME, envelope);
        return;
      case 'DEPT':
        server.to(`dept:${scope.id}`).to('role:ADMIN').emit(SOCKET_EVENT_NAME, envelope);
        return;
    }
  }

  /**
   * 房间映射：
   * - 所有已鉴权连接：global（GLOBAL 事件）+ user:<本人> + role:<角色> + dept:<部门>（若有）
   * - SUPERVISOR：额外加入全部下属的 user:<id> 房间，覆盖所辖销售相关事件
   * - ADMIN：通过 role:ADMIN 接收所有 USER / DEPT 定向事件（全量）
   */
  private async roomsFor(actor: AuthenticatedUser): Promise<string[]> {
    const rooms = new Set<string>(['global', `user:${actor.id}`, `role:${actor.role}`]);
    const self = await this.users.findOne({
      where: { id: actor.id },
      select: { id: true, deptId: true },
    });
    if (self?.deptId != null) rooms.add(`dept:${self.deptId}`);
    if (actor.role === ROLE.SUPERVISOR) {
      const subordinates = await this.users.find({
        where: { supervisorId: actor.id },
        select: { id: true },
      });
      for (const sub of subordinates) rooms.add(`user:${sub.id}`);
    }
    return [...rooms];
  }

  private reject(client: Socket, reason: string): void {
    this.logger.warn(`reject ws connection: ${reason}`);
    client.disconnect(true);
  }
}

function extractToken(client: Socket): string | null {
  const auth = client.handshake.auth as Record<string, unknown> | undefined;
  const fromAuth = auth?.['token'];
  if (typeof fromAuth === 'string' && fromAuth.trim().length > 0) return fromAuth.trim();
  const header = client.handshake.headers.authorization;
  const raw = typeof header === 'string' ? header : '';
  const token = raw.startsWith('Bearer ') ? raw.slice(7).trim() : '';
  return token.length > 0 ? token : null;
}

function isValidScope(value: unknown): value is EventScope {
  if (typeof value !== 'object' || value === null) return false;
  const scope = value as { type?: unknown; id?: unknown };
  return (
    (scope.type === 'GLOBAL' || scope.type === 'USER' || scope.type === 'DEPT') &&
    typeof scope.id === 'number' &&
    Number.isInteger(scope.id)
  );
}

export { EVENT_CHANNEL };
