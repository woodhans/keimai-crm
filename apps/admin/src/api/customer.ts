/**
 * 客户 REST 封装。写操作 DTO 与响应复用 @keimai/shared 的单一来源。
 * TODO: CustomerListItem / CustomerDetail / TrajectoryItem 目前只存在于后端
 * customer.dto.ts，尚未进入 packages/shared；待后端补充后改为 import type。
 */

import type {
  CustomerActionResponse,
  CustomerAssignRequest,
  CustomerClaimRequest,
  CustomerImportRequest,
  CustomerImportResponse,
  CustomerRecycleRequest,
} from '@keimai/shared';
import type { Paginated } from '@keimai/shared';
import { apiGet, apiPost, apiPostLong } from './client';

export interface CustomerListItem {
  readonly id: number;
  readonly name: string;
  /** 企业名称（CH-28 分配弹窗只读展示）。 */
  readonly company: string | null;
  readonly phoneMask: string;
  /** V2.2 脱敏手机号数组（列表/详情按「;」拆）。 */
  readonly phones: readonly string[];
  /** CH-48：GET /customers 列表下发明文手机号，供客户资料页表格直显。 */
  readonly phonePlain?: string | null;
  /** CH-48：列表明文手机号数组（按「;」拆）。 */
  readonly phonePlainList?: readonly string[];
  /** V2.2 公司地址（= 注册地址）。 */
  readonly registeredAddress: string | null;
  /** V2.2 所属行业。 */
  readonly industry: string | null;
  readonly ownerId: number | null;
  /** 归属业务员姓名（sys_user.name）；公共池（ownerId=null）为 null。 */
  readonly ownerName: string | null;
  /** CH-71：完整归属路径（如「张三-李四」）。 */
  readonly ownerPath?: string | null;
  readonly poolStatus: string;
  readonly status: string;
  readonly version: number;
}

export interface CustomerDetail extends CustomerListItem {
  readonly wechatId: string | null;
  readonly remark: string;
  readonly company: string | null;
  readonly title: string | null;
  readonly source: string | null;
  /** 明文手机号：ADMIN 全量；销售/主管仅自己名下与公共池客户非空，他人名下恒 null。 */
  readonly phonePlain: string | null;
  /** 明文手机号数组（按上条归属规则非空，按「;」拆）。 */
  readonly phonePlainList: readonly string[];
  /** V2.2 更多电话数组（含固话）。 */
  readonly morePhoneList: readonly string[];
  /** 企查查模板工商字段（V2.1.3 / V2.2）。 */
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

export interface CustomerListQuery {
  /** CH-71：按归属业务员筛选（受角色权限守卫）。 */
  readonly ownerFilterId?: number;
  /** CH-28：客户姓名模糊搜索（避开 Function.name 冲突，服务端字段名为 keyword）。 */
  readonly keyword?: string;
  readonly poolStatus?: string;
  readonly status?: string;
  /** V2.2 所属行业模糊筛选。 */
  readonly industry?: string;
  /** V2.2 公司地址（注册地址）模糊筛选。 */
  readonly registeredAddress?: string;
  /** CH-27：仅已分配客户（任务页）。 */
  readonly assignedOnly?: boolean;
  readonly page?: number;
  readonly pageSize?: number;
}

/** 把 DTO 转成 axios 可接受的查询参数：boolean -> 0/1（后端隐式转换回 boolean）。 */
function toQuery(query: CustomerListQuery): Record<string, string | number | undefined> {
  const { assignedOnly, ...rest } = query;
  return {
    ...rest,
    ...(assignedOnly !== undefined ? { assignedOnly: assignedOnly ? 1 : 0 } : {}),
  };
}

/** 老调用（不带分页参数）保持返回数组。 */
export function listCustomers(query: CustomerListQuery = {}): Promise<readonly CustomerListItem[]> {
  return apiGet<readonly CustomerListItem[]>('/customers', toQuery(query));
}

/** CH-27 服务端分页：后端返回 { items, total, page, pageSize }。 */
export function listCustomersPaged(
  query: CustomerListQuery,
): Promise<Paginated<CustomerListItem>> {
  return apiGet<Paginated<CustomerListItem>>('/customers', toQuery(query));
}

export function listPool(query: CustomerListQuery = {}): Promise<readonly CustomerListItem[]> {
  return apiGet<readonly CustomerListItem[]>('/customers/pool', toQuery(query));
}

/** CH-27 公共池服务端分页。 */
export function listPoolPaged(query: CustomerListQuery): Promise<Paginated<CustomerListItem>> {
  return apiGet<Paginated<CustomerListItem>>('/customers/pool', toQuery(query));
}

/** CH-51：全库所属行业去重列表（PC/APP 下拉选项单一来源）。 */
export function listIndustries(): Promise<{ readonly items: readonly string[] }> {
  return apiGet<{ readonly items: readonly string[] }>('/customers/industries');
}

export function getCustomer(id: number): Promise<CustomerDetail> {
  return apiGet<CustomerDetail>(`/customers/${id}`);
}

export function getTrajectory(id: number): Promise<readonly TrajectoryItem[]> {
  return apiGet<readonly TrajectoryItem[]>(`/customers/${id}/trajectory`);
}

/** CH-62：大批量导入最多可能耗时数分钟，仅此接口使用 5 分钟超时。 */
export function importCustomers(body: CustomerImportRequest): Promise<CustomerImportResponse> {
  return apiPostLong<CustomerImportResponse>('/customers/import', body);
}

/** V2.2：管理员修改有效手机号 / 更多电话（多号「;」分隔）。 */
export interface UpdatePhonesResponse {
  readonly customerId: number;
  readonly phoneMask: string;
  readonly morePhones: string | null;
}

export function updateCustomerPhones(
  id: number,
  body: { phone: string; morePhones?: string },
): Promise<UpdatePhonesResponse> {
  return apiPost<UpdatePhonesResponse>(`/customers/${id}/phones`, body);
}

/** CH-73：右键标记客户业务状态。 */
export function updateCustomerStatus(
  id: number,
  status: string,
): Promise<{ readonly customerId: number; readonly status: string }> {
  return apiPost(`/customers/${id}/status`, { status });
}

/** CH-57：编辑客户详情备注（公共池 / 客户资料详情共用）。 */
export function updateCustomerRemark(
  id: number,
  remark: string,
): Promise<{ readonly customerId: number; readonly remark: string }> {
  return apiPost(`/customers/${id}/remark`, { remark });
}

export function claimCustomer(
  id: number,
  body: CustomerClaimRequest,
): Promise<CustomerActionResponse> {
  return apiPost<CustomerActionResponse>(`/customers/${id}/claim`, body);
}

export function assignCustomer(
  id: number,
  body: CustomerAssignRequest,
): Promise<CustomerActionResponse> {
  return apiPost<CustomerActionResponse>(`/customers/${id}/assign`, body);
}

export function recycleCustomer(
  id: number,
  body: CustomerRecycleRequest,
): Promise<CustomerActionResponse> {
  return apiPost<CustomerActionResponse>(`/customers/${id}/recycle`, body);
}
