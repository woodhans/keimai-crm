/** 跟进 DTO。全部校验常量来自 shared tag.enum.ts，本文件零硬编码。 */

import { IsArray, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { FOLLOW_UP_SUMMARY_MIN_LENGTH, INTENTION, type Intention } from '@keimai/shared';

export class CreateFollowUpRequest {
  @IsInt() @Min(1) public customerId!: number;
  @IsInt() @Min(1) public callSessionId!: number;
  @IsString() @MaxLength(2048) public summary!: string;
  public intention!: Intention;
  @IsOptional() public nextFollowAt?: Date | null;
  @IsArray() public tags!: ReadonlyArray<{ tagId: number; value?: string | null }>;
  @IsOptional() public isSupplemented?: boolean;
}

export class UpdateFollowUpRequest {
  @IsOptional() @IsString() @MaxLength(2048) public summary?: string;
  @IsOptional() public intention?: Intention;
  @IsOptional() public nextFollowAt?: Date | null;
}

/** 供 OpenAPI/前端展示的最小契约；常量单一来源在 shared。 */
export const FOLLOW_UP_SUMMARY_MIN = FOLLOW_UP_SUMMARY_MIN_LENGTH;
export const FOLLOW_UP_INTENTIONS = Object.values(INTENTION);
