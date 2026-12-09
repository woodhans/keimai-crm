/**
 * 四变量渲染：复用 shared renderTemplateVariables（唯一真值），
 * **只作用于文本 content**；附件名与二进制逐字不变。渲染结果不落库。
 */

import {
  renderTemplateVariables,
  type VariableContext,
  type VariableRenderResult,
} from '@keimai/shared';

/** 文本渲染（不写库、不改附件）。 */
export function renderText(content: string, context: VariableContext): VariableRenderResult {
  return renderTemplateVariables(content, context);
}

/**
 * 附件清单原样返回：文件名、扩展名、字节数逐字保留，不解析变量、不插值、不重命名。
 * 服务端签名 URL 只由 signed-url.service 生成，不进入本函数输出。
 */
export function preserveAttachmentManifest(
  attachments: readonly { fileName: string; fileExt: string; fileSize: number }[],
): readonly { fileName: string; fileExt: string; fileSize: number }[] {
  return attachments.map((item) => ({
    fileName: item.fileName,
    fileExt: item.fileExt,
    fileSize: item.fileSize,
  }));
}
