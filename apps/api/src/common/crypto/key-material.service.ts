/**
 * 密钥材料：64 hex → 32 bytes，构造期断言（技术文档 §10.10 铁律）。
 * 任何缺失/长度错误的密钥必须启动即失败，**禁止硬编码回退**。
 */

import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { loadJwtConfig, type JwtConfig } from '../../config/jwt.config';

export const AES_KEY_BYTES = 32;
export const HMAC_KEY_BYTES = 32;

function assertHexKey(value: string, name: string, bytes: number): Buffer {
  if (new RegExp(`^[0-9a-fA-F]{${bytes * 2}}$`).test(value) !== true) {
    throw new Error(`${name} must be exactly ${bytes * 2} hex characters (${bytes} bytes)`);
  }
  return Buffer.from(value, 'hex');
}

@Injectable()
export class KeyMaterialService {
  public readonly aesKey: Buffer;
  public readonly hmacKey: Buffer;
  public readonly kmsKeyId: string;

  constructor(config: JwtConfig = loadJwtConfig()) {
    this.aesKey = assertHexKey(config.aesKey, 'AES_KEY', AES_KEY_BYTES);
    this.hmacKey = assertHexKey(config.hmacKey, 'HMAC_KEY', HMAC_KEY_BYTES);
    this.kmsKeyId = config.kmsKeyId;
    if (this.aesKey.equals(this.hmacKey)) {
      throw new Error('AES_KEY and HMAC_KEY must be distinct');
    }
  }

  /** 域分离派生子密钥，避免同一材料跨用途复用。 */
  public derive(purpose: string): Buffer {
    return createHash('sha256').update(this.hmacKey).update(':').update(purpose).digest();
  }
}
