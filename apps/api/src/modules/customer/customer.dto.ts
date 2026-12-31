/** 客户模块 DTO（列表/明细/轨迹查询）。写操作 DTO 复用 shared customer-import/customer-action。 */

import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** V2.2 管理员编辑电话（有效手机号可多号「;」分隔）。 */
export class UpdatePhonesDto {
  @IsString()
  @MaxLength(255)
  public phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  public morePhones?: string;
}

/** CH-73：标记客户业务状态（右键菜单八态）。 */
export class UpdateStatusDto {
  @IsIn(['PENDING', 'ASSIGNED', 'CONFIRMED', 'VERIFING', 'PASSED', 'REJECTED', 'TIMEOUT', 'INVALID'])
  public status!: string;
}

/** CH-59：客户详情备注编辑（所有已登录角色可改，不设字数上限）。 */
export class UpdateRemarkDto {
  @IsString()
  public remark!: string;
}

export interface UpdatePhonesResponse {
  readonly customerId: number;
  readonly phoneMask: string;
  readonly morePhones: string | null;
}

export class CustomerListQuery {
  /** CH-71：按归属业务员筛选（独立参数名，避开 DataScopeInterceptor 对 ownerId 的全局剥离；受角色守卫）。 */
  @IsOptional()
  @IsInt()
  @Min(1)
  public ownerFilterId?: number;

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

  /** V2.2 所属行业模糊筛选。 */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  public industry?: string;

  /** V2.2 公司地址（注册地址）模糊筛选。 */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  public registeredAddress?: string;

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
  /** 脱敏手机号串（多号「;」分隔，原样返回，兼容旧端）。 */
  readonly phoneMask: string;
  /** V2.2 脱敏手机号数组（按「;」拆，供端侧展示「手机号1/2/3」）。 */
  readonly phones: readonly string[];
  /** CH-48：GET /customers 列表按角色数据范围下发明文手机号，供后台客户资料页表格直显并留痕。 */
  readonly phonePlain?: string | null;
  /** CH-48：列表明文手机号数组（按「;」拆）。 */
  readonly phonePlainList?: readonly string[];
  /** V2.2 公司地址（= 注册地址）。 */
  readonly registeredAddress: string | null;
  /** V2.2 所属行业。 */
  readonly industry: string | null;
  readonly ownerId: number | null;
  /** 归属业务员姓名（sys_user.name）；ownerId 为 NULL（公共池）时为 null。 */
  readonly ownerName: string | null;
  /** CH-71：完整归属路径（如「张三 - 李四」）；无历史归属时为 null。 */
  readonly ownerPath?: string | null;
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
  /** 明文手机号：ADMIN 全量；销售/主管仅自己名下与公共池客户非空，他人名下恒 null。多号「;」分隔原样返回。 */
  readonly phonePlain: string | null;
  /** 明文手机号数组（按上条归属规则非空；按「;」拆）。 */
  readonly phonePlainList: readonly string[];
  /** V2.2 更多电话数组（按「;」拆，含固话）。 */
  readonly morePhoneList: readonly string[];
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
