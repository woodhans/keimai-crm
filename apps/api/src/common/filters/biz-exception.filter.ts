/** BizException → HTTP 200 + body.code（业务错误不走 HTTP 状态码）。文案只取 shared errorMessage()。 */

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ERROR_CODE } from '@keimai/shared';
import { BizException } from './biz.exception';
import { fail } from '../interceptors/response.interceptor';

@Catch()
export class BizExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(BizExceptionFilter.name);

  public catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof BizException) {
      response.status(200).json(fail(exception.code));
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code =
        status === 401
          ? ERROR_CODE.UNAUTHORIZED
          : status === 403
            ? ERROR_CODE.FORBIDDEN
            : status === 404
              ? ERROR_CODE.NOT_FOUND
              : status === 400 || status === 422
                ? ERROR_CODE.VALIDATION_FAILED
                : status === 429
                  ? ERROR_CODE.RATE_LIMITED
                  : ERROR_CODE.INTERNAL_ERROR;
      response.status(200).json(fail(code));
      return;
    }
    this.logger.error(exception instanceof Error ? exception.message : String(exception));
    response.status(200).json(fail(ERROR_CODE.INTERNAL_ERROR));
  }
}
