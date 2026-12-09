/** HMAC-SHA256 盲索引：hex 64 位，与 customer.phone_hash CHAR(64) 严格对齐。 */

import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { KeyMaterialService } from './key-material.service';

export const BLIND_INDEX_HEX_LENGTH = 64;

@Injectable()
export class HmacBlindIndexService {
  constructor(private readonly keys: KeyMaterialService) {}

  /** 先做 E.164 风格规范化（去空格与连字符），再 HMAC；原始输入不落库。 */
  public blindIndex(phone: string): string {
    const normalized = phone.replace(/[\s-]/g, '');
    const digest = createHmac('sha256', this.keys.derive('customer.phone_hash'))
      .update(normalized, 'utf8')
      .digest('hex');
    if (digest.length !== BLIND_INDEX_HEX_LENGTH) {
      throw new Error('HMAC blind index length mismatch');
    }
    return digest;
  }
}
