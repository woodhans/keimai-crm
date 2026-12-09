/**
 * V1.0 附录 B 四变量。变量集一字不改、不扩容。
 * 这是全仓唯一一处必然包含中文字符串字面量的位置：占位符本身即业务数据，
 * 由 V1.0 定稿强制逐字保留（R-54 / Q-27 / 验收 25、27）。
 * 其余中文仅出现在注释、JSDoc 与 SQL COMMENT 中。
 *
 * 规则：替换只作用于文本 content；附件不解析、不插值、不改文件名；
 * 缺失值替换为空串并给出提示；未知变量原样保留且不阻断；
 * 替换结果不落库，复制出去即纯文本快照、不回溯。
 */

export const TEMPLATE_VARIABLES = {
  CUSTOMER_NAME: '{客户姓名}',
  SALES_NAME: '{业务员姓名}',
  COMPANY: '{公司}',
  PRODUCT: '{产品}',
} as const;

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[keyof typeof TEMPLATE_VARIABLES];

/** 固定顺序，供编辑面板「插入变量」与三端一致性校验使用。 */
export const TEMPLATE_VARIABLE_KEYS: readonly TemplateVariable[] = [
  TEMPLATE_VARIABLES.CUSTOMER_NAME,
  TEMPLATE_VARIABLES.SALES_NAME,
  TEMPLATE_VARIABLES.COMPANY,
  TEMPLATE_VARIABLES.PRODUCT,
] as const;

export interface VariableContext {
  readonly customerName?: string;
  readonly salesName?: string;
  readonly company?: string;
  readonly product?: string;
}

export interface VariableRenderWarning {
  readonly code: 'VAR_MISSING' | 'UNKNOWN_VAR';
  readonly variable: string;
  readonly blocking: false;
}

export interface VariableRenderResult {
  readonly text: string;
  readonly applied: readonly string[];
  readonly warnings: readonly VariableRenderWarning[];
}

/** 变量与上下文取值来源的映射，集中定义避免三端各自硬编码。 */
function resolveContextValues(
  context: VariableContext,
): Readonly<Record<TemplateVariable, string>> {
  return {
    [TEMPLATE_VARIABLES.CUSTOMER_NAME]: context.customerName ?? '',
    [TEMPLATE_VARIABLES.SALES_NAME]: context.salesName ?? '',
    [TEMPLATE_VARIABLES.COMPANY]: context.company ?? '',
    [TEMPLATE_VARIABLES.PRODUCT]: context.product ?? '',
  } as Record<TemplateVariable, string>;
}

/**
 * 纯函数：在模板正文上执行四变量替换。
 * 缺失值 -> 空串 + 非阻断提示；未知 {...} -> 原样保留 + 非阻断提示。
 */
export function renderTemplateVariables(
  content: string,
  context: VariableContext,
): VariableRenderResult {
  const values = resolveContextValues(context);
  const warnings: VariableRenderWarning[] = [];
  const applied: string[] = [];

  let text = content;
  for (const variable of TEMPLATE_VARIABLE_KEYS) {
    if (!text.includes(variable)) {
      continue;
    }
    const value = values[variable];
    if (value === '') {
      warnings.push({ code: 'VAR_MISSING', variable, blocking: false });
    }
    text = text.split(variable).join(value);
    applied.push(variable);
  }

  const unknownPattern = /\{[^{}]*\}/g;
  const unknown = text.match(unknownPattern) ?? [];
  for (const token of unknown) {
    if (!(TEMPLATE_VARIABLE_KEYS as readonly string[]).includes(token)) {
      warnings.push({ code: 'UNKNOWN_VAR', variable: token, blocking: false });
    }
  }

  return { text, applied, warnings };
}

/** 三个系统默认兜底行的中文标题由迁移脚本按 type 回填，此处仅登记映射键。 */
export const SYSTEM_DEFAULT_TITLE_BY_TYPE = {
  VERIFY: 'VERIFY_SYSTEM_DEFAULT_TITLE',
  INTRO: 'INTRO_SYSTEM_DEFAULT_TITLE',
  INTENT: 'INTENT_SYSTEM_DEFAULT_TITLE',
} as const;
