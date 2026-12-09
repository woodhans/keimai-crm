/**
 * 公共基础设施全局模块。
 *
 * EventBusService / REDIS_CLIENT / 加密与存储 service 被所有业务模块注入。
 * 若只在 AppModule 的 providers 声明，NestJS 根模块的 provider 对子模块不可见，
 * 会导致 websocket / customer / template 等模块启动时报 DI 无法解析。
 * 用 @Global() 模块统一导出，业务模块零改动即可注入。
 */
import { Global, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { createRedisConnectionOptions } from '../config/redis.config';
import { loadJwtConfig } from '../config/jwt.config';
import { KeyMaterialService } from './crypto/key-material.service';
import { AesGcmService } from './crypto/aes-gcm.service';
import { HmacBlindIndexService } from './crypto/hmac-blind-index.service';
import { EventBusService, REDIS_CLIENT, REDIS_SUBSCRIBER_CLIENT } from './events/event-bus.service';
import { InMemoryIdempotentStore } from './interceptors/idempotency.interceptor';
import { RedisLockService } from './lock/redis-lock.service';
import { MinioService } from './storage/minio.service';
import { RedisTokenBlacklist, TOKEN_BLACKLIST } from './guards/token-blacklist';

@Global()
@Module({
  providers: [
    { provide: REDIS_CLIENT, useFactory: () => new Redis(createRedisConnectionOptions()) },
    // 订阅专用连接：ioredis 连接进入 subscriber 模式后不能再执行 publish 等普通命令。
    // enableReadyCheck:false —— subscriber 模式下 ioredis 的 readyCheck 会发 INFO 命令，
    // 触发 "Connection in subscriber mode" 噪音错误（日志污染，非业务故障）。
    {
      provide: REDIS_SUBSCRIBER_CLIENT,
      useFactory: () => new Redis({ ...createRedisConnectionOptions(), enableReadyCheck: false }),
    },
    // KeyMaterialService 构造器参数是 interface JwtConfig（编译后为 Object），
    // NestJS 无法自动注入；用工厂显式构造，内部仍走 loadJwtConfig() 读取 env。
    { provide: KeyMaterialService, useFactory: () => new KeyMaterialService(loadJwtConfig()) },
    // IdempotencyInterceptor 通过 @Inject(InMemoryIdempotentStore) 取此 provider。
    InMemoryIdempotentStore,
    // Token 黑名单唯一实例：Redis 跨进程 + 本进程兜底。
    { provide: TOKEN_BLACKLIST, useClass: RedisTokenBlacklist },
    AesGcmService,
    HmacBlindIndexService,
    EventBusService,
    RedisLockService,
    MinioService,
  ],
  exports: [
    REDIS_CLIENT,
    REDIS_SUBSCRIBER_CLIENT,
    KeyMaterialService,
    InMemoryIdempotentStore,
    TOKEN_BLACKLIST,
    AesGcmService,
    HmacBlindIndexService,
    EventBusService,
    RedisLockService,
    MinioService,
  ],
})
export class CommonModule {}
