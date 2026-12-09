/** 客户模块 DTO（列表/明细/轨迹查询）。写操作 DTO 复用 shared customer-import/customer-action。 */

import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CustomerListQuery {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  public poolStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  public status?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  public page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  public pageSize?: number;
}

export interface CustomerListItem {
  readonly id: number;
  readonly name: string;
  readonly phoneMask: string;
  readonly ownerId: number | null;
  /** 归属业务员姓名（sys_user.name）；ownerId 为 NULL（公共池）时为 null。 */
  readonly ownerName: string | null;
  readonly poolStatus: string;
  readonly status: string;
  /** 乐观锁版本：前端不展示，但抢领 / 分配 / 回收必须回传。 */
  readonly version: number;
}

export interface CustomerDetail extends CustomerListItem {
  readonly wechatId: string | null;
  readonly remark: string;
  readonly company: string | null;
  readonly title: string | null;
  readonly source: string | null;
  /** 仅 ADMIN 明文查看时填充；其余角色恒 null。 */
  readonly phonePlain: string | null;
  /** 成立日期 `YYYY-MM-DD`；无法识别 / 未导入时为 null。 */
  readonly establishDate: string | null;
  readonly registeredAddress: string | null;
  readonly registeredZip: string | null;
  readonly morePhones: string | null;
}

export interface TrajectoryItem {
  readonly at: string;
  readonly action: string;
  readonly actorId: number | null;
  readonly detail: Record<string, unknown>;
}
