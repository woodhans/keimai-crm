/** 客户模块 DTO（列表/明细/轨迹查询）。写操作 DTO 复用 shared customer-import/customer-action。 */

import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CustomerListQuery {
  /**
   * CH-28：客户姓名模糊搜索。
   * ★ 不可用 name 作字段名：Nest ValidationPipe 把 DTO transform 为函数对象，
   *   Function.name 内置属性（'anonymous'）会污染该字段，导致恒加 LIKE '%anonymous%'。
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  public keyword?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  public poolStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  public status?: string;

  /** CH-27：仅列已分配客户（owner_id IS NOT NULL），供任务页服务端分页。query 传 '1'。 */
  @IsOptional()
  @IsIn(['0', '1', 0, 1])
  public assignedOnly?: string | number;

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
  /** 企业名称（CH-28 分配弹窗只读展示）。 */
  readonly company: string | null;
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
