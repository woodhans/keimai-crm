/** 统一响应体 {code,message,data}；code=0 成功，失败码全部来自 shared ERROR_CODE。 */

import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { ERROR_CODE, errorMessage } from '@keimai/shared';

export interface ApiResponse<T> {
  readonly code: number;
  readonly message: string;
  readonly data: T | null;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { code: ERROR_CODE.OK, message: errorMessage(ERROR_CODE.OK), data };
}

export function fail(code: number, data: null = null): ApiResponse<never> {
  return { code, message: errorMessage(code), data };
}

/** 全局响应包装：控制器只需返回 data，由本拦截器包成统一信封。 */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  public intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiResponse<unknown>> {
    return next.handle().pipe(map((data: unknown) => ok(data ?? null)));
  }
}
