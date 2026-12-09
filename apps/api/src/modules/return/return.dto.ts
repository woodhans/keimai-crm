/** 回流 DTO：GET /returns 查询 + 内部 applyReturn 输入契约。 */

import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import type { ReturnReasonCode } from '@keimai/shared';

export class ReturnListQuery {
  @IsOptional() @IsInt() @Min(1) public customerId?: number;
  @IsOptional() @IsInt() @Min(1) public salesId?: number;
  @IsOptional() @IsString() @MaxLength(7) public belongMonth?: string;
}

/** 无效触达 → 回流状态机输入。callSessionId 保证 uk_call 幂等。 */
export interface ApplyReturnInput {
  readonly customerId: number;
  readonly salesId: number;
  readonly salesName: string;
  readonly callSessionId: number;
  readonly reasonCode: ReturnReasonCode;
  readonly reasonName: string;
  readonly touchedAt: Date;
}

export interface ApplyReturnResult {
  readonly returned: boolean;
  readonly returnId: number | null;
  readonly poolReturnSeq: number;
  readonly systemTagId: number | null;
  readonly cooldownUntil: string | null;
}
