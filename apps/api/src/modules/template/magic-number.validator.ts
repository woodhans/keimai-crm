/**
 * 附件双校验：扩展名白名单（42209）+ 二进制魔数（42210）+ 大小上限（42211）。
 * 失败时**不落库、不上传 MinIO、不生成对象**；文件名与二进制逐字保留。
 */

import { createHash } from 'node:crypto';
import {
  ATTACHMENT_CATEGORY,
  ATTACHMENT_EXT_WHITELIST,
  ERROR_CODE,
  MAGIC_CHECK,
  type AttachmentCategory,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';

export const MAX_DOC_BYTES = 20 * 1024 * 1024;
export const MAX_AV_BYTES = 100 * 1024 * 1024;

interface MagicRule {
  readonly ext: readonly string[];
  readonly category: AttachmentCategory;
  readonly mime: string;
  readonly signatures: readonly Buffer[];
}

const RULES: readonly MagicRule[] = [
  {
    ext: ['pdf'],
    category: ATTACHMENT_CATEGORY.DOC,
    mime: 'application/pdf',
    signatures: [Buffer.from('%PDF', 'ascii')],
  },
  {
    ext: ['doc'],
    category: ATTACHMENT_CATEGORY.DOC,
    mime: 'application/msword',
    signatures: [Buffer.from('d0cf11e0a1b11ae1', 'hex')],
  },
  {
    ext: ['docx'],
    category: ATTACHMENT_CATEGORY.DOC,
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    signatures: [Buffer.from('504b0304', 'hex')],
  },
  {
    ext: ['ppt'],
    category: ATTACHMENT_CATEGORY.PRESENTATION,
    mime: 'application/vnd.ms-powerpoint',
    signatures: [Buffer.from('d0cf11e0a1b11ae1', 'hex')],
  },
  {
    ext: ['pptx'],
    category: ATTACHMENT_CATEGORY.PRESENTATION,
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    signatures: [Buffer.from('504b0304', 'hex')],
  },
  {
    ext: ['jpg', 'jpeg'],
    category: ATTACHMENT_CATEGORY.IMAGE,
    mime: 'image/jpeg',
    signatures: [
      Buffer.from('ffd8ffe0', 'hex'),
      Buffer.from('ffd8ffe1', 'hex'),
      Buffer.from('ffd8ffdb', 'hex'),
    ],
  },
  {
    ext: ['png'],
    category: ATTACHMENT_CATEGORY.IMAGE,
    mime: 'image/png',
    signatures: [Buffer.from('89504e470d0a1a0a', 'hex')],
  },
  {
    ext: ['gif'],
    category: ATTACHMENT_CATEGORY.IMAGE,
    mime: 'image/gif',
    signatures: [Buffer.from('474946383761', 'ascii'), Buffer.from('474946383961', 'ascii')],
  },
  {
    ext: ['webp'],
    category: ATTACHMENT_CATEGORY.IMAGE,
    mime: 'image/webp',
    signatures: [Buffer.from('52494646', 'ascii')],
  },
  {
    ext: ['mp3'],
    category: ATTACHMENT_CATEGORY.AUDIO_VIDEO,
    mime: 'audio/mpeg',
    signatures: [
      Buffer.from('494433', 'ascii'),
      Buffer.from('fffb', 'hex'),
      Buffer.from('fff3', 'hex'),
    ],
  },
  {
    ext: ['mp4'],
    category: ATTACHMENT_CATEGORY.AUDIO_VIDEO,
    mime: 'video/mp4',
    signatures: [Buffer.from('66747970', 'ascii')],
  },
  {
    ext: ['m4a'],
    category: ATTACHMENT_CATEGORY.AUDIO_VIDEO,
    mime: 'audio/mp4',
    signatures: [Buffer.from('66747970', 'ascii')],
  },
  {
    ext: ['wav'],
    category: ATTACHMENT_CATEGORY.AUDIO_VIDEO,
    mime: 'audio/wav',
    signatures: [Buffer.from('52494646', 'ascii')],
  },
];

export interface ValidatedAttachment {
  readonly ext: string;
  readonly category: AttachmentCategory;
  readonly mimeType: string;
  readonly magicNumber: string;
  readonly checksum: string;
  readonly size: number;
}

/** 二进制前 8 字节 hex（CHAR(16)，逐字落库）。 */
export function magicHex(buffer: Buffer): string {
  return buffer.subarray(0, 8).toString('hex').padEnd(16, '0').slice(0, 16);
}

/** 双校验：扩展名白名单 → 二进制魔数 → 大小。任一失败抛带 shared 错误码的异常。 */
export function validateAttachment(fileName: string, buffer: Buffer): ValidatedAttachment {
  const ext = fileName.includes('.')
    ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase()
    : '';
  if (!ATTACHMENT_EXT_WHITELIST.includes(ext)) {
    throw new BizException(ERROR_CODE.ATTACHMENT_EXT_FORBIDDEN);
  }
  const rule = RULES.find((item) => item.ext.includes(ext));
  if (
    rule === undefined ||
    !rule.signatures.some((sig) => buffer.subarray(0, sig.length).equals(sig))
  ) {
    throw new BizException(ERROR_CODE.MAGIC_NUMBER_FAILED);
  }
  const limit = rule.category === ATTACHMENT_CATEGORY.AUDIO_VIDEO ? MAX_AV_BYTES : MAX_DOC_BYTES;
  if (buffer.length > limit) {
    throw new BizException(ERROR_CODE.ATTACHMENT_SIZE_EXCEEDED);
  }
  return {
    ext,
    category: rule.category,
    mimeType: rule.mime,
    magicNumber: magicHex(buffer),
    checksum: createHash('sha256').update(buffer).digest('hex'),
    size: buffer.length,
  };
}

/** 判定结果标签（供日志/审计，非业务判定入口）。 */
export function magicCheckLabel(
  buffer: Buffer,
  ext: string,
): typeof MAGIC_CHECK.PASS | typeof MAGIC_CHECK.FAIL {
  try {
    validateAttachment(`probe.${ext}`, buffer);
    return MAGIC_CHECK.PASS;
  } catch {
    return MAGIC_CHECK.FAIL;
  }
}
