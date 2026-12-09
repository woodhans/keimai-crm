/**
 * 幂等拦截器：requestNo 命中即返回首次结果，不重复执行写操作。
 * 内存实现便于单测；生产实例可注入 Redis 后端（同一 IdempotentStore 接口）。
 */

import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
  Optional,
} from '@nestjs/common';
import { Observable, of } from 'rxjs';

export interface IdempotentStore {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
}

export class InMemoryIdempotentStore implements IdempotentStore {
  private readonly entries = new Map<string, { value: unknown; until: number }>();

  public async get(key: string): Promise<unknown | undefined> {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.until <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  public async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.entries.set(key, { value, until: Date.now() + ttlSeconds * 1000 });
  }
}

export const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  // IdempotentStore 是 interface（编译后为 Object），NestJS 无法按类型解析；
  // 必须 @Inject 指向容器中的具体 provider，并用 @Optional 保证未注册时
  // 退回内置内存实现（单测与无 DI 场景）。
  constructor(
    @Optional()
    @Inject(InMemoryIdempotentStore)
    private readonly store: IdempotentStore = new InMemoryIdempotentStore(),
  ) {}

  public async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
      body: Record<string, unknown>;
    }>();
    const header = request.headers['x-request-no'];
    const requestNo =
      (typeof header === 'string' ? header : '') ||
      (typeof request.body.requestNo === 'string' ? request.body.requestNo : '');
    if (requestNo.length === 0) return next.handle();

    const key = `km:idem:${requestNo}`;
    const cached = await this.store.get(key);
    if (cached !== undefined) return of(cached);

    return new Observable<unknown>((subscriber) => {
      const subscription = next.handle().subscribe({
        next: (value: unknown) => {
          void this.store.set(key, value, IDEMPOTENCY_TTL_SECONDS);
          subscriber.next(value);
        },
        error: (error: unknown) => subscriber.error(error),
        complete: () => subscriber.complete(),
      });
      return () => subscription.unsubscribe();
    });
  }
}
