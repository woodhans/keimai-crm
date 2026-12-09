/** AES-256-GCM 电话号密文。密文格式 v1.<iv hex>.<tag hex>.<cipher hex>；IV 每次随机 12 字节。 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { KeyMaterialService } from './key-material.service';

const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

@Injectable()
export class AesGcmService {
  constructor(private readonly keys: KeyMaterialService) {}

  public encrypt(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.keys.aesKey, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('hex'), tag.toString('hex'), encrypted.toString('hex')].join('.');
  }

  public decrypt(payload: string): string {
    const parts = payload.split('.');
    if (parts.length !== 4 || parts[0] !== VERSION) {
      throw new Error('Invalid AES-GCM payload');
    }
    const ivHex = parts[1] ?? '';
    const tagHex = parts[2] ?? '';
    const cipherHex = parts[3] ?? '';
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const cipher = Buffer.from(cipherHex, 'hex');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('Invalid AES-GCM payload');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.keys.aesKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8');
  }

  /** 列表展示掩码：138****2337。 */
  public static mask(phone: string): string {
    if (phone.length < 7) return '****';
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
  }
}
