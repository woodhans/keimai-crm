/** 业务异常：只携带 shared ERROR_CODE 中的码，文案由 BizExceptionFilter 统一从 errorMessage() 取。 */

import { ERROR_CODE, type ErrorCode } from '@keimai/shared';

export class BizException extends Error {
  public readonly code: number;

  constructor(code: ErrorCode | number, detail?: string) {
    super(detail ?? String(code));
    this.name = 'BizException';
    this.code = code;
  }

  public static unauthorized(): BizException {
    return new BizException(ERROR_CODE.UNAUTHORIZED);
  }

  public static forbidden(): BizException {
    return new BizException(ERROR_CODE.FORBIDDEN);
  }

  public static notFound(): BizException {
    return new BizException(ERROR_CODE.NOT_FOUND);
  }
}
