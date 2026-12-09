/** 用户模块 DTO。前端传 ownerId 等范围字段由 DataScopeInterceptor 一律忽略。 */

import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { ALL_ROLES, type Role } from '@keimai/shared';

export class UpdateUserRequest {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  public name?: string;

  @IsOptional()
  @IsIn(ALL_ROLES as unknown as string[])
  public role?: Role;

  @IsOptional()
  @IsInt()
  @Min(1)
  public supervisorId?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  public status?: number;
}

export interface UserListItem {
  readonly id: number;
  readonly name: string;
  readonly account: string;
  readonly role: Role;
  readonly status: number;
  readonly supervisorId: number | null;
}

export interface DisableUserResult {
  readonly userId: number;
  readonly customerIds: readonly number[];
  readonly disabledAt: string;
  readonly eventId: string;
}
