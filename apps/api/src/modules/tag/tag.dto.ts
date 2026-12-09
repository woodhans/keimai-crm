/** 标签 DTO：字典写 / 客户标签移除。系统标签无任何写 DTO（结构上不可能被调用）。 */

import { IsArray, IsInt, IsIn, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { VALUE_TYPE, type ValueType } from '@keimai/shared';

export class CreateDictionaryRequest {
  @IsString()
  @MaxLength(64)
  public tagName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  public category?: string;

  @IsOptional()
  @IsIn([VALUE_TYPE.NONE, VALUE_TYPE.TEXT] as unknown as string[])
  public valueType?: ValueType;

  @IsOptional()
  @IsInt()
  public valueRequired?: number;
}

export class UpdateDictionaryRequest {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  public tagName?: string;

  @IsOptional()
  @IsInt()
  public enabled?: number;
}

export class AttachBizTagsRequest {
  @IsArray()
  public tags!: ReadonlyArray<{ tagId: number; value?: string | null }>;
}

export class RemoveTagRequest {
  @IsInt()
  @Min(1)
  public tagInstanceId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  public reason?: string;
}
