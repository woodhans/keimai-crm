/** 用户模块 DTO。前端传 ownerId 等范围字段由 DataScopeInterceptor 一律忽略。 */

import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, Matches } from 'class-validator';
import { ALL_ROLES, ROLE, type PageQuery, type Role } from '@keimai/shared';

/** CH-26：允许后台创建的角色（禁止创建 ADMIN，防权限膨胀）。 */
export const CREATABLE_ROLES = [ROLE.SUPERVISOR, ROLE.SALES] as const;

/** CH-26：新增账号请求。 */
export class CreateUserRequest {
  @IsString()
  @MaxLength(64)
  public name!: string;

  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_@.\-+]+$/, { message: 'account 含非法字符' })
  public account!: string;

  @IsString()
  @MaxLength(128)
  public password!: string;

  @IsIn(CREATABLE_ROLES as unknown as string[])
  public role!: Role;

  @IsOptional()
  @IsInt()
  @Min(1)
  public supervisorId?: number;

  /** CH-29：手机号（11 位中国大陆号），可选。 */
  @IsOptional()
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  public phone?: string;

  /** CH-50：主卡;副卡1;副卡2（首个为主卡），空串表示解绑。 */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^(|1[3-9]\d{9}(;1[3-9]\d{9})*)$/, { message: '主副卡号码格式不正确，用分号分隔多个 11 位手机号' })
  public simPhones?: string;
}

/** CH-26：用户列表查询（分页 + 筛选）。 */
export class UserListQuery implements PageQuery {
  @IsOptional()
  @IsInt()
  @Min(1)
  public page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  public pageSize?: number;

  @IsOptional()
  @IsIn(ALL_ROLES as unknown as string[])
  public role?: Role;

  @IsOptional()
  @IsInt()
  @Min(0)
  public status?: number;
}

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

  /** CH-29：手机号（11 位中国大陆号），可选。 */
  @IsOptional()
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  public phone?: string;

  /** CH-50：主卡;副卡1;副卡2（首个为主卡），空串表示解绑。 */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^(|1[3-9]\d{9}(;1[3-9]\d{9})*)$/, { message: '主副卡号码格式不正确，用分号分隔多个 11 位手机号' })
  public simPhones?: string;
}

export interface UserListItem {
  readonly id: number;
  readonly name: string;
  /** 账号（手机号账号）：列表展示时由前端脱敏，后端返回原值供编辑回填。 */
  readonly account: string;
  /** CH-29：手机号列表展示；未绑定为 null。 */
  readonly phone: string | null;
  /** CH-50：主卡;副卡1;副卡2；未绑定为 null。 */
  readonly simPhones: string | null;
  readonly role: Role;
  readonly status: number;
  readonly supervisorId: number | null;
  /** CH-26：所属主管姓名（冗余展示，避免前端二次请求）。 */
  readonly supervisorName: string | null;
  /** CH-26：创建时间（ISO 字符串）。 */
  readonly createdAt: string;
}

/** CH-26：主管下拉（仅 ADMIN 创建时选择所属主管用）。 */
export interface SupervisorOption {
  readonly id: number;
  readonly name: string;
  readonly account: string;
}

export interface DisableUserResult {
  readonly userId: number;
  readonly customerIds: readonly number[];
  readonly disabledAt: string;
  readonly eventId: string;
}
