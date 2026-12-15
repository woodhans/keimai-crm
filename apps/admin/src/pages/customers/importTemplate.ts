/**
 * 客户资料导入模板（企查查高级搜索导出格式对齐）。
 *
 * 模板布局与《【企查查】装饰行业-高级搜索》导出文件逐格一致：
 *   第 1 行：企查查免责声明（单格长文本）
 *   第 2 行：表头 —— 企业名称 / 法定代表人 / 成立日期 / 注册地址 / 所属行业 / 有效手机号 / 更多电话
 *   第 3 行：样例数据
 *
 * ★ 解析必须**先定位表头行**再取数：企查查导出的第 1 行是免责声明，
 *   直接用 `sheet_to_json`（默认拿第 1 行当表头）会解析出错误结构。
 *
 * ★ 只做「表头 → 字段」映射与单元格文本化；手机号 / 日期的合法性判定
 *   统一在服务端（shared normalizeImport*）执行，前端不做第二套规则。
 */

import * as XLSX from 'xlsx';
import type { CustomerImportRow } from '@keimai/shared';

export const TEMPLATE_FILE_NAME = '客户资料导入模板.xlsx';

/** 表头顺序即模板列顺序，导出时逐字使用。 */
export const TEMPLATE_HEADERS = [
  '企业名称',
  '法定代表人',
  '成立日期',
  '注册地址',
  '所属行业',
  '有效手机号',
  '更多电话',
] as const;

/** 第 1 行免责声明（企查查导出原文，去掉不可见控制字符）。 */
export const TEMPLATE_DISCLAIMER =
  '声明：本数据仅供参考，不构成企查查对任何人之明示或暗示的观点或保证。' +
  '您不得将本数据向任何第三方出售/向境外传输/在境外存储、使用；' +
  '同时您不得利用本数据从事任何违法违规行为。否则，由此产生的一切后果由您自行承担。\n' +
  '查企业  上企查查    联系电话：400 - 928 - 2212    了解更多请登录：www.qcc.com';

/** 第 3 行样例（与企查查导出的真实样例一致）。 */
export const TEMPLATE_SAMPLE_ROW = [
  '湖南德弘电热材料科技有限公司',
  '王世青',
  '2023-02-08',
  '湖南省衡阳市珠晖区东阳渡街道衡阳（国际）眼镜小镇内',
  '包装家具',
  '13501829955;15918721909',
  '0734-8213379;13501973755',
] as const;

/** 表头别名 → 导入行字段。兼容旧模板（姓名 / 手机号 / 公司）。 */
const HEADER_FIELD_MAP: ReadonlyMap<string, keyof CustomerImportRow> = new Map([
  ['企业名称', 'company'],
  ['公司', 'company'],
  ['法定代表人', 'name'],
  ['姓名', 'name'],
  ['客户姓名', 'name'],
  ['成立日期', 'establishDate'],
  ['注册地址', 'registeredAddress'],
  ['所属行业', 'industry'],
  ['行业', 'industry'],
  // 兼容旧模板：旧列仍可解析，但新模板不再提供。
  ['注册地址邮编', 'registeredZip'],
  ['邮编', 'registeredZip'],
  ['有效手机号', 'phone'],
  ['手机号', 'phone'],
  ['更多电话', 'morePhones'],
]);

/** 定位表头所需的最少命中列数（模板 7 列，容忍用户删列）。 */
const MIN_HEADER_HITS = 2;
/** 只在前若干行里找表头，避免把正文误判成表头。 */
const HEADER_SCAN_LIMIT = 20;

export interface ParsedImport {
  /** 已映射为接口契约的行（未做业务校验）。 */
  readonly rows: CustomerImportRow[];
  /** 表头所在行号（0 基），便于排错提示。 */
  readonly headerRowIndex: number;
  /** 模板中未识别的表头列，原样回显给用户。 */
  readonly unknownHeaders: readonly string[];
}

/** 生成与企查查导出同构的工作簿（免责声明 + 表头 + 样例）。 */
export function buildTemplateWorkbook(): XLSX.WorkBook {
  const sheet = XLSX.utils.aoa_to_sheet([
    [TEMPLATE_DISCLAIMER, '', '', '', '', '', ''],
    [...TEMPLATE_HEADERS],
    [...TEMPLATE_SAMPLE_ROW],
  ]);
  sheet['!cols'] = [
    { wch: 34 },
    { wch: 12 },
    { wch: 14 },
    { wch: 40 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet');
  return workbook;
}

/** 触发浏览器下载模板。 */
export function downloadTemplate(): void {
  XLSX.writeFile(buildTemplateWorkbook(), TEMPLATE_FILE_NAME);
}

/**
 * 解析导入文件：定位表头行 → 逐行映射 → 丢弃全空行。
 * 表头找不到 / 无数据行时抛 Error（消息直接面向用户）。
 */
export function parseImportWorkbook(bytes: Uint8Array): ParsedImport {
  const workbook = XLSX.read(bytes, { type: 'array' });
  const sheetName: string = workbook.SheetNames[0] ?? '';
  const sheet = workbook.Sheets[sheetName];
  if (sheet === undefined) throw new Error('Excel 中无可用工作表');

  // raw:false → 取单元格显示文本（日期 / 数字按单元格格式渲染），避免序列号与科学计数法。
  const grid = XLSX.utils.sheet_to_json<readonly unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });
  if (grid.length === 0) throw new Error('Excel 中无内容');

  const headerRowIndex = grid.findIndex(
    (line, index) => index < HEADER_SCAN_LIMIT && countHeaderHits(line) >= MIN_HEADER_HITS,
  );
  if (headerRowIndex < 0) {
    throw new Error(
      `未找到表头行（需包含「${TEMPLATE_HEADERS.join(' / ')}」中的至少 ${MIN_HEADER_HITS} 列）`,
    );
  }

  const headerLine = grid[headerRowIndex] ?? [];
  const columns = headerLine.map((cell) => normalizeHeader(cell));
  const unknownHeaders = columns.filter(
    (header) => header !== '' && !HEADER_FIELD_MAP.has(header),
  );

  const rows: CustomerImportRow[] = [];
  for (let line = headerRowIndex + 1; line < grid.length; line += 1) {
    const cells = grid[line] ?? [];
    const row = emptyRow();
    let filled = false;
    columns.forEach((header, column) => {
      const field = HEADER_FIELD_MAP.get(header);
      if (field === undefined) return;
      const text = cellToText(cells[column]);
      if (text !== '') filled = true;
      assign(row, field, text);
    });
    if (filled) rows.push(row);
  }

  if (rows.length === 0) throw new Error('Excel 中无数据行');
  return { rows, headerRowIndex, unknownHeaders };
}

function emptyRow(): CustomerImportRow {
  return { name: '', phone: '', remark: '' };
}

function assign(row: CustomerImportRow, field: keyof CustomerImportRow, value: string): void {
  // 契约里 name / phone / remark 必填（zod default），其余可选；此处按字段名写入。
  (row as Record<string, string>)[field] = value;
}

function countHeaderHits(line: readonly unknown[]): number {
  let hits = 0;
  for (const cell of line) {
    if (HEADER_FIELD_MAP.has(normalizeHeader(cell))) hits += 1;
  }
  return hits;
}

/** 表头归一：去空白（含全角空格）与不可见控制字符。 */
function normalizeHeader(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  return String(cell)
    .replace(/[\s\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
    .trim();
}

/** 单元格 → 文本；数字避免科学计数法，日期对象转 YYYY-MM-DD。 */
function cellToText(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return '';
    const month = String(cell.getMonth() + 1).padStart(2, '0');
    const day = String(cell.getDate()).padStart(2, '0');
    return `${cell.getFullYear()}-${month}-${day}`;
  }
  if (typeof cell === 'number') {
    return Number.isInteger(cell) ? String(cell) : String(cell);
  }
  return String(cell).trim();
}
