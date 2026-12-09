/** 密钥构造期断言 + AES-GCM 往返 + 盲索引 64hex（§10.10）。 */

import { describe, expect, it } from 'vitest';
import { KeyMaterialService } from './key-material.service';
import { AesGcmService } from './aes-gcm.service';
import { HmacBlindIndexService } from './hmac-blind-index.service';

const AES = '11'.repeat(32);
const HMAC = '22'.repeat(32);

function cfg(aesKey = AES, hmacKey = HMAC) {
  return {
    accessSecret: 'a',
    refreshSecret: 'r',
    accessTtl: '2h',
    refreshTtl: '7d',
    issuer: 'keimai-crm',
    audience: 'keimai-clients',
    nonceInfo: 'n',
    aesKey,
    hmacKey,
    kmsKeyId: 'kms-test',
  };
}

describe('密钥材料构造期断言', () => {
  it('64hex → 32 字节', () => {
    const keys = new KeyMaterialService(cfg());
    expect(keys.aesKey).toHaveLength(32);
    expect(keys.hmacKey).toHaveLength(32);
  });

  it('长度不是 64hex 直接抛错', () => {
    expect(() => new KeyMaterialService(cfg('abcd', HMAC))).toThrow(/AES_KEY/);
    expect(() => new KeyMaterialService(cfg(AES, 'zz'))).toThrow(/HMAC_KEY/);
  });

  it('两把密钥相同直接抛错', () => {
    expect(() => new KeyMaterialService(cfg(AES, AES))).toThrow(/distinct/);
  });
});

describe('AES-256-GCM', () => {
  it('往返一致且每次 IV 不同', () => {
    const aes = new AesGcmService(new KeyMaterialService(cfg()));
    const first = aes.encrypt('13812342337');
    const second = aes.encrypt('13812342337');
    expect(first).not.toBe(second);
    expect(aes.decrypt(first)).toBe('13812342337');
    expect(aes.decrypt(second)).toBe('13812342337');
  });

  it('篡改 auth tag 解密失败', () => {
    const aes = new AesGcmService(new KeyMaterialService(cfg()));
    const parts = aes.encrypt('13812342337').split('.');
    expect(parts[0]).toBe('v1');
    const bad = `${parts[0]}.${parts[1]}.${'00'.repeat(16)}.${parts[3]}`;
    expect(() => aes.decrypt(bad)).toThrow();
  });
});

describe('HMAC 盲索引', () => {
  it('恒为 64 位 hex 且确定性', () => {
    const blind = new HmacBlindIndexService(new KeyMaterialService(cfg()));
    const a = blind.blindIndex('138-1234-2337');
    const b = blind.blindIndex('13812342337');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });
});
