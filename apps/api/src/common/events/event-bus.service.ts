/** Redis km:events Pub/Sub。只发 shared event-catalog 已声明事件名，绝不裸发字符串。 */

import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import {
  EVENT_CHANNEL,
  createEventEnvelope,
  isKnownEventName,
  type EventName,
  type EventScope,
} from '@keimai/shared';
import { loadRedisConfig } from '../../config/redis.config';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
/** 专供 Pub/Sub 订阅的连接（ioredis subscriber 模式下该连接只能用于订阅）。 */
export const REDIS_SUBSCRIBER_CLIENT = Symbol('REDIS_SUBSCRIBER_CLIENT');

@Injectable()
export class EventBusService implements OnModuleDestroy {
  /**
   * ★ 必须用**两个** Redis 连接：
   *   ioredis 的连接一旦进入 subscriber 模式（subscribe()），该连接就**只能**用于
   *   订阅，publish() 等普通命令会抛 "Connection in subscriber mode"。
   *   因此 publish（业务侧发事件）用普通连接，subscribe（网关收事件）用独立连接。
   */
  private readonly subscriber: Redis;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_SUBSCRIBER_CLIENT) private readonly subscriberRedis: Redis,
  ) {
    this.subscriber = subscriberRedis;
  }

  public async publish<P>(
    eventName: EventName,
    scope: EventScope,
    payload: P,
    eventId: string,
    occurredAt: string,
  ): Promise<void> {
    if (isKnownEventName(eventName) !== true) {
      throw new Error(`Unknown event name: ${String(eventName)}`);
    }
    const config = loadRedisConfig();
    const envelope = createEventEnvelope(eventId, eventName, occurredAt, scope, payload);
    await this.redis.publish(config.eventChannel ?? EVENT_CHANNEL, JSON.stringify(envelope));
  }

  public async subscribe(handler: (raw: string) => void): Promise<void> {
    const config = loadRedisConfig();
    await this.subscriber.subscribe(config.eventChannel ?? EVENT_CHANNEL);
    this.subscriber.on('message', (_channel: string, message: string) => handler(message));
  }

  public onModuleDestroy(): void {
    this.redis.disconnect();
    this.subscriber.disconnect();
  }
}
