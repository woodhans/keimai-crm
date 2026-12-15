/**
 * 导入模板解析单测。
 *
 * 覆盖企查查导出布局的关键风险：第 1 行是免责声明，**不能**当表头用；
 * 必须先定位表头行再映射，且「-」等占位值原样交给服务端规范化。
 */

import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  TEMPLATE_HEADERS,
  buildTemplateWorkbook,
  parseImportWorkbook,
} from './importTemplate';

function toBytes(rows: readonly (readonly unknown[])[]): Uint8Array {
  const sheet = XLSX.utils.aoa_to_sheet(rows.map((line) => [...line]));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet');
  const out = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

describe('导入模板生成', () => {
  it('模板与企查查导出同构：免责声明 + 表头 + 样例，且可被自己解析', () => {
    const workbook = buildTemplateWorkbook();
    const sheet = workbook.Sheets['Sheet'];
    if (sheet === undefined) throw new Error('模板缺 Sheet 工作表');
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false });
    expect(grid[1]).toEqual([...TEMPLATE_HEADERS]);

    const out = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseImportWorkbook(new Uint8Array(out));
    expect(parsed.headerRowIndex).toBe(1);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      company: '湖南德弘电热材料科技有限公司',
      name: '王世青',
      establishDate: '2023-02-08',
      registeredAddress: '湖南省衡阳市珠晖区东阳渡街道衡阳（国际）眼镜小镇内',
      industry: '包装家具',
      phone: '13501829955;15918721909',
      morePhones: '0734-8213379;13501973755',
    });
  });
});

describe('导入文件解析', () => {
  it('第 1 行为免责声明时仍能定位表头并映射 7 列', () => {
    const parsed = parseImportWorkbook(
      toBytes([
        ['声明：本数据仅供参考……', '', '', '', '', '', ''],
        [...TEMPLATE_HEADERS],
        ['甲公司', '张三', '2020-01-02', '某市某区 1 号', '包装家具', '13800010001', '-'],
        ['乙公司', '李四', '2019/12/31', '某市某区 2 号', '家具制造', '13800010002;13900010005', '0734-88881234'],
      ]),
    );
    expect(parsed.headerRowIndex).toBe(1);
    expect(parsed.unknownHeaders).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1]).toMatchObject({
      company: '乙公司',
      name: '李四',
      establishDate: '2019/12/31',
      industry: '家具制造',
      phone: '13800010002;13900010005',
      morePhones: '0734-88881234',
    });
  });

  it('手机号 / 所属行业为数字单元格时按文本输出，不出科学计数法', () => {
    const parsed = parseImportWorkbook(
      toBytes([
        [...TEMPLATE_HEADERS],
        ['丙公司', '王五', '2021-06-01', '某市某区 3 号', 421001, 18173403798, ''],
      ]),
    );
    expect(parsed.rows[0]).toMatchObject({ industry: '421001', phone: '18173403798' });
  });

  it('全空行被丢弃，表头行本身不计入数据', () => {
    const parsed = parseImportWorkbook(
      toBytes([
        [...TEMPLATE_HEADERS],
        ['丁公司', '赵六', '', '', '', '13800010004', ''],
        ['', '', '', '', '', '', ''],
      ]),
    );
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.name).toBe('赵六');
  });

  it('表头行缺失时抛出面向用户的错误', () => {
    expect(() => parseImportWorkbook(toBytes([['随便写点啥'], ['还是随便']]))).toThrow(/未找到表头行/);
  });

  it('未知表头列被忽略并回显', () => {
    const parsed = parseImportWorkbook(
      toBytes([
        [...TEMPLATE_HEADERS, '注册资本'],
        ['戊公司', '孙七', '', '', '', '13800010005', '', '1000万'],
      ]),
    );
    expect(parsed.unknownHeaders).toEqual(['注册资本']);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.phone).toBe('13800010005');
  });
});

/** 可选：传入真实企查查导出文件做端到端解析（QCC_FIXTURE=文件绝对路径）。 */
const fixture = process.env['QCC_FIXTURE'];
describe.skipIf(fixture === undefined || fixture.length === 0)('真实企查查导出文件', () => {
  it('可被解析且列映射正确', async () => {
    const { readFile } = await import('node:fs/promises');
    const bytes = new Uint8Array(await readFile(fixture as string));
    const parsed = parseImportWorkbook(bytes);
    expect(parsed.headerRowIndex).toBe(1);
    expect(parsed.rows.length).toBeGreaterThan(0);
    expect(parsed.rows[0]).toMatchObject({
      company: '湖南德弘电热材料科技有限公司',
      name: '王世青',
      establishDate: '2023-02-08',
      industry: '包装家具',
      phone: '13501829955;15918721909',
    });
  });
});
