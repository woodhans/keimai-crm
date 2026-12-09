/**
 * WebSocket 网关：Redis Pub/Sub 'km:events' → Socket.IO 扇出。
 * 前端只订阅推送（零轮询）；事件名复用 shared event-catalog，零新增。
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OnGatewayDisconnect, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { EVENT_CHANNEL, SOCKET_EVENT_NAME } from '@keimai/shared';
import { EventBusService } from '../../common/events/event-bus.service';

export { SOCKET_EVENT_NAME };

@Injectable()
@WebSocketGateway({ namespace: '/km', cors: { origin: '*' } })
export class EventsGateway implements OnModuleInit, OnGatewayDisconnect {
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer() private server: Server | undefined;

  constructor(private readonly events: EventBusService) {}

  public onModuleInit(): void {
    // 订阅一次；EventBusService 保证只向 EVENT_CHANNEL 订阅。
    void this.events.subscribe((raw: string) => this.fanout(raw));
  }

  public handleDisconnect(_client: Socket): void {
    // 连接由 Socket.IO 自行回收，无需定时器或心跳轮询。
  }

  /** 解析失败的消息丢弃并记录，绝不把原始报文发给客户端。 */
  private fanout(raw: string): void {
    let envelope: unknown;
    try {
      envelope = JSON.parse(raw) as unknown;
    } catch {
      this.logger.warn('discard malformed event envelope');
      return;
    }
    if (typeof envelope !== 'object' || envelope === null) return;
    this.server?.emit(SOCKET_EVENT_NAME, envelope);
  }
}

export { EVENT_CHANNEL };
