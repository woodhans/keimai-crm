import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ERROR_CODE } from '@keimai/shared';
import { BizExceptionFilter } from './biz-exception.filter';

describe('CH-61 全局异常过滤器 zod 校验错误映射', () => {
  it('ZodError 返回 42201 而不是 50001', () => {
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const filter = new BizExceptionFilter();
    const host = {
      switchToHttp: () => ({ getResponse: () => ({ status, json }) }),
    } as never;

    try {
      z.object({ phone: z.string().max(1) }).parse({ phone: 'too-long' });
    } catch (error: unknown) {
      filter.catch(error, host);
    }

    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: ERROR_CODE.VALIDATION_FAILED }),
    );
  });
});
