/**
 * POST /customers/import 的请求/响应契约（B1 补充，不修改任何既有契约）。
 * V2.2 起去重键改为「法定代表人 + 企业名称」upsert；phone_hash 降级为普通索引，
 * 仅存首个手机号的盲索引供检索。一个客户可有多个手机号（; 分隔整体加密）。
 *
 * ★ 企查查模板适配（V2.2）：行结构对齐《企查查包装家具高级搜索》导出列
 *   企业名称 / 法定代表人 / 成立日期 / 注册地址 / 所属行业 / 有效手机号 / 更多电话。
 *   导入源是外部导出文件，脏数据是常态，因此：
 *   - 本 schema 只做「长度与类型」兜底，**不再对手机号做整批正则校验**；
 *   - 业务判定（姓名非空 / 手机号可规范化）逐行在服务端执行，非法行记入
 *     `failed[]` 并继续导入其余行，避免一行脏数据废掉整批。
 *   - 规范化函数在本文件导出，服务端是唯一调用方（前端不做判定，避免两套规则）。
 */

import { z } from 'zod';

/** 兼容旧客户端的请求字段。V2.2 起一律按「法定代表人 + 企业名称」upsert，两个值均保留但不再改变行为。 */
export const DUPLICATE_POLICY = {
  SKIP: 'SKIP',
  REJECT: 'REJECT',
} as const;

export type DuplicatePolicy = (typeof DUPLICATE_POLICY)[keyof typeof DUPLICATE_POLICY];

/** 有效手机号：11 位、1[3-9] 开头（规范化后判定）；固话与 10/11/12 号段一律非法。 */
export const IMPORT_PHONE_PATTERN = /^1[3-9]\d{9}$/;

/** 企查查导出里常见的「无值占位」，落库前统一当空值处理。 */
const PLACEHOLDER_VALUES = new Set([
  '',
  '-',
  '--',
  '—',
  '——',
  '无',
  '暂无',
  'N/A',
  'n/a',
  'NA',
  'null',
  'NULL',
]);

/**
 * 文本规范化：去首尾空白、占位值转 null。
 * 超长由调用方按目标列长度截断（DB 侧是 VARCHAR 硬长度）。
 */
export function normalizeImportText(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  return PLACEHOLDER_VALUES.has(text) ? null : text;
}

/**
 * 有效手机号规范化：返回 11 位数字，非法返回 null。
 *
 * 允许的脏格式：空格 / 连字符 / 括号 / 前导 +86 或 86；
 * 允许一格多号（分隔符 / 、 , ， ; ； 或空白），取第一个合法手机号。
 * 不含分隔符且不是 11 位时**不做子串猜测**，避免把固话里的一段数字误当手机号。
 */
export function normalizeImportPhone(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const digits = text.replace(/\D/g, '');
  if (IMPORT_PHONE_PATTERN.test(digits)) return digits;
  const compact = text.replace(/\s/g, '');
  const hasSeparator = /[/、,，;；\s]/.test(text);
  const hasCountryCode = /^\+?86/.test(compact);
  if (!hasSeparator && !hasCountryCode) return null;
  const candidates = digits.match(/1[3-9]\d{9}/g);
  return candidates === null || candidates.length === 0 ? null : candidates[0]!;
}

/**
 * V2.2 多手机号提取：返回一格内全部合法手机号（去重、保序），用「;」拼接。
 * 固话 / 短号直接忽略；一格无合法手机号返回 null。
 *
 * 例：`13501829955;15918721909` → `13501829955;15918721909`。
 */
export function normalizeImportPhones(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const found: string[] = text.match(/1[3-9]\d{9}/g) ?? [];
  const unique = found.filter((phone, index) => found.indexOf(phone) === index);
  return unique.length === 0 ? null : unique.join(';');
}

/**
 * V2.2 更多电话规范化：保留固话 / 手机 / 区号，按「;」统一分隔并去重。
 * 与「有效手机号」不同，这里不做 11 位手机号过滤——企查查导出的固话同样要展示。
 */
export function normalizeImportMorePhones(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (PLACEHOLDER_VALUES.has(text)) return null;
  const parts = text
    .split(/[;；,，、\s]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const unique = parts.filter((part, index) => parts.indexOf(part) === index);
  return unique.length === 0 ? null : unique.join(';');
}

/**
 * 成立日期规范化：返回 `YYYY-MM-DD`，无法识别返回 null（工商信息缺失不阻断客户导入）。
 *
 * 支持：`2024-05-20` / `2024/5/20` / `2024.05.20` / `2024年5月20日` /
 * Excel 日期序列号（纯 5 位数字，按 1899-12-30 基准换算）/ Date 对象（按 UTC 日历日，xlsx 产出即 UTC 零点）。
 */
export function normalizeImportDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : formatUtcDate(raw);
  }
  const text = String(raw).trim();
  if (PLACEHOLDER_VALUES.has(text)) return null;

  const matched = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(text);
  if (matched !== null) {
    const year = Number(matched[1]);
    const month = Number(matched[2]);
    const day = Number(matched[3]);
    if (!isRealDate(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }
  if (/^\d{5}$/.test(text)) {
    const serial = Number(text);
    const date = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
    return Number.isNaN(date.getTime()) ? null : formatUtcDate(date);
  }
  return null;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
  );
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export const customerImportRowSchema = z.object({
  /** 模板「法定代表人」→ customer.name；空值由服务端逐行判失败。 */
  name: z.string().max(64).default(''),
  /** CH-61：模板「有效手机号」原始文本，不设字数上限（企查查多号码行可达 255+ 字符）；格式判定在服务端逐行执行。 */
  phone: z.string().default(''),
  wechatId: z.string().max(64).optional(),
  /** CH-59：客户备注不设字数上限。 */
  remark: z.string().default(''),
  /** 模板「企业名称」。 */
  company: z.string().max(128).optional(),
  title: z.string().max(64).optional(),
  source: z.string().max(32).optional(),
  /** 模板「成立日期」，原始文本，服务端规范化为 DATE。 */
  establishDate: z.string().max(64).optional(),
  /** 模板「注册地址」。 */
  registeredAddress: z.string().max(255).optional(),
  /** V2.2 模板「所属行业」（取代原「注册地址邮编」）。 */
  industry: z.string().max(64).optional(),
  /** 保留字段：旧模板「注册地址邮编」仍可解析，但新模板不再提供。 */
  registeredZip: z.string().max(32).optional(),
  /** 模板「更多电话」；多个号码用「;」分隔原样保留（含固话）。 */
  morePhones: z.string().max(255).optional(),
});

export const customerImportSchema = z.object({
  /** 幂等键：同一 importJobId 重放返回首次结果，不重复建客户。 */
  importJobId: z.string().min(1).max(64),
  duplicatePolicy: z
    .enum([DUPLICATE_POLICY.SKIP, DUPLICATE_POLICY.REJECT])
    .default(DUPLICATE_POLICY.SKIP),
  /** CH-62：不设最大行数上限（支持 6000+ 行企查查导出文件）。 */
  rows: z.array(customerImportRowSchema).min(1),
});

export type CustomerImportRequest = z.infer<typeof customerImportSchema>;
export type CustomerImportRow = z.infer<typeof customerImportRowSchema>;

export interface CustomerImportFailure {
  readonly rowIndex: number;
  readonly code: number;
  readonly reason: string;
}

export interface CustomerImportResponse {
  readonly importJobId: string;
  readonly total: number;
  /** 按「法定代表人 + 企业名称」未命中、新建的行数。 */
  readonly created: number;
  /** V2.2 按「法定代表人 + 企业名称」命中并全量覆盖导入字段的行数。 */
  readonly updated: number;
  /** 兼容旧客户端：V2.2 起恒为 0（不再按手机号跳过）。 */
  readonly duplicated: number;
  readonly failed: readonly CustomerImportFailure[];
  /** 新建 + 更新的客户 ID（去重保序）。 */
  readonly customerIds: readonly number[];
}
