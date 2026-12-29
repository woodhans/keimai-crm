/**
 * 企查查模板导入规范化单测。
 *
 * 规则单一来源：服务端逐行判定，前端不复制第二套规则。
 * 覆盖：占位值转空、手机号脏格式、日期多格式、Excel 序列号、非法值返回 null（不抛）。
 */

import { describe, expect, it } from 'vitest';
import {
  customerImportSchema,
  normalizeImportDate,
  normalizeImportMorePhones,
  normalizeImportPhone,
  normalizeImportPhones,
  normalizeImportText,
} from './customer-import.dto';

describe('normalizeImportText', () => {
  it('占位值统一转 null', () => {
    for (const value of ['', '  ', '-', '--', '—', '无', 'N/A', 'null']) {
      expect(normalizeImportText(value)).toBeNull();
    }
  });

  it('正常文本去首尾空白', () => {
    expect(normalizeImportText('  衡阳市弘湘产业更新发展有限责任公司 ')).toBe(
      '衡阳市弘湘产业更新发展有限责任公司',
    );
  });

  it('undefined / null 输入返回 null', () => {
    expect(normalizeImportText(undefined)).toBeNull();
    expect(normalizeImportText(null)).toBeNull();
  });
});

describe('normalizeImportPhone', () => {
  it('标准 11 位直接通过', () => {
    expect(normalizeImportPhone('18173403798')).toBe('18173403798');
  });

  it('空格 / 连字符 / 括号 / +86 前缀可规范化', () => {
    expect(normalizeImportPhone('181 7340 3798')).toBe('18173403798');
    expect(normalizeImportPhone('181-7340-3798')).toBe('18173403798');
    expect(normalizeImportPhone('(181)73403798')).toBe('18173403798');
    expect(normalizeImportPhone('+86 18173403798')).toBe('18173403798');
    expect(normalizeImportPhone('8618173403798')).toBe('18173403798');
  });

  it('一格多号取第一个合法手机号', () => {
    expect(normalizeImportPhone('13800010001/13900010002')).toBe('13800010001');
    expect(normalizeImportPhone('13800010001、13900010002')).toBe('13800010001');
  });

  it('固话与占位值返回 null（不做子串猜测）', () => {
    expect(normalizeImportPhone('0734-88881234')).toBeNull();
    expect(normalizeImportPhone('073488881234')).toBeNull();
    expect(normalizeImportPhone('-')).toBeNull();
    expect(normalizeImportPhone('')).toBeNull();
    expect(normalizeImportPhone('12345678901')).toBeNull();
  });

  it('数字单元格可规范化', () => {
    expect(normalizeImportPhone(18173403798)).toBe('18173403798');
  });
});

describe('normalizeImportPhones', () => {
  it('提取全部合法手机号并按「;」去重保序', () => {
    expect(normalizeImportPhones('13501829955;15918721909')).toBe('13501829955;15918721909');
    expect(normalizeImportPhones('13501829955、15918721909、13501829955')).toBe(
      '13501829955;15918721909',
    );
  });

  it('忽略固话与短号，无合法手机号返回 null', () => {
    expect(normalizeImportPhones('0734-8213379;13501973755')).toBe('13501973755');
    expect(normalizeImportPhones('0734-8213379')).toBeNull();
    expect(normalizeImportPhones('-')).toBeNull();
  });
});

describe('normalizeImportMorePhones', () => {
  it('保留固话与手机，统一分号分隔并去重', () => {
    expect(normalizeImportMorePhones('0734-8213379;13501973755')).toBe(
      '0734-8213379;13501973755',
    );
    expect(normalizeImportMorePhones('0734-8213379、13501973755、0734-8213379')).toBe(
      '0734-8213379;13501973755',
    );
  });

  it('占位值与空串返回 null', () => {
    expect(normalizeImportMorePhones('-')).toBeNull();
    expect(normalizeImportMorePhones('   ')).toBeNull();
  });
});

describe('normalizeImportDate', () => {
  it('多种分隔符与中文日期', () => {
    expect(normalizeImportDate('2024-05-20')).toBe('2024-05-20');
    expect(normalizeImportDate('2024/5/20')).toBe('2024-05-20');
    expect(normalizeImportDate('2024.05.20')).toBe('2024-05-20');
    expect(normalizeImportDate('2024年5月20日')).toBe('2024-05-20');
  });

  it('Excel 日期序列号按 1899-12-30 基准换算', () => {
    expect(normalizeImportDate('45432')).toBe('2024-05-20');
  });

  it('Date 对象按 UTC 日历日输出（xlsx 产出即 UTC 零点）', () => {
    expect(normalizeImportDate(new Date(Date.UTC(2024, 4, 20)))).toBe('2024-05-20');
  });

  it('非法日期与占位值返回 null，不抛异常', () => {
    expect(normalizeImportDate('2024-02-30')).toBeNull();
    expect(normalizeImportDate('2024-13-01')).toBeNull();
    expect(normalizeImportDate('-')).toBeNull();
    expect(normalizeImportDate('待定')).toBeNull();
    expect(normalizeImportDate('2024')).toBeNull();
    expect(normalizeImportDate(undefined)).toBeNull();
  });
});

describe('CH-61 有效手机号不设字数上限', () => {
  it('255+ 字符多号码行通过契约校验并可由 normalizeImportPhones 全量提取', () => {
    const phone = Array.from({ length: 24 }, (_, i) => `1380000${String(i).padStart(4, '0')}`).join(';');
    expect(phone.length).toBeGreaterThan(255);
    const parsed = customerImportSchema.parse({
      importJobId: 'job-long-phone',
      rows: [{ name: '张三', company: '示例公司', phone }],
    });
    expect(parsed.rows[0]?.phone).toBe(phone);
    expect(normalizeImportPhones(phone)?.split(';').length).toBe(24);
  });
});

describe('CH-62 导入行数不设上限', () => {
  it('6000 行请求通过契约校验', () => {
    const rows = Array.from({ length: 6000 }, (_, i) => ({
      name: `联系人${i}`,
      company: `企业${i}`,
      phone: '13800001111',
      remark: '',
    }));
    const parsed = customerImportSchema.parse({ importJobId: 'job-6000', rows });
    expect(parsed.rows.length).toBe(6000);
  });
});
