/**
 * checksum canonical 拼接与签名密钥派生（设计 §10.7）。
 *
 * canonical 字段名按 ASCII 升序固定为：
 *   callDateMs|callToken|customerId|dataSource|deviceId|direction|durationSec|offline|phoneHash|salesId
 * checksum = HMAC_SHA256(derivedKey, canonical).hex
 * derivedKey = HKDF(ikm = signNonce, salt = sessionSalt, info = "km/call-report/v2.1")
 * signNonce 由登录后 GET /auth/nonce 下发、刷新 Token 时轮换；绝不硬编码于 APK 或配置文件。
 */

import { createHmac, hkdfSync } from 'node:crypto';

/** 固定字段顺序，禁止依赖 JSON 序列化顺序。 */
export const CANONICAL_FIELDS: readonly string[] = [
  'callDateMs',
  'callToken',
  'customerId',
  'dataSource',
  'deviceId',
  'direction',
  'durationSec',
  'offline',
  'phoneHash',
  'salesId',
] as const;

export const SIGNING_KEY_INFO = 'km/call-report/v2.1' as const;
export const SIGNING_KEY_LENGTH_BYTES = 32 as const;
export const FIELD_SEPARATOR = '|' as const;

export interface CanonicalReport {
  readonly callDateMs: number;
  readonly callToken: string;
  readonly customerId: number | null;
  readonly dataSource: string;
  readonly deviceId: string;
  readonly direction: string;
  readonly durationSec: number;
  readonly offline: boolean;
  readonly phoneHash: string;
  readonly salesId: number;
}

/** 校验 CANONICAL_FIELDS 确实为 ASCII 升序，供静态自检调用。 */
export function isCanonicalOrderValid(): boolean {
  const sorted = [...CANONICAL_FIELDS].sort();
  return sorted.every((field, index) => field === CANONICAL_FIELDS[index]);
}

function normalizeFieldValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return String(value);
}

/** 按固定字段顺序生成 canonical 字符串：field=value 以 | 连接。 */
export function buildCanonicalString(report: CanonicalReport): string {
  if (!isCanonicalOrderValid()) {
    throw new Error('Canonical field order is not ASCII ascending');
  }
  const record = report as unknown as Readonly<Record<string, unknown>>;
  return CANONICAL_FIELDS.map((field) => `${field}=${normalizeFieldValue(record[field])}`).join(
    FIELD_SEPARATOR,
  );
}

/**
 * 由登录 nonce 派生报文签名密钥。
 * sessionSalt 由会话下发，与 signNonce 分离；二者都不落盘到客户端常量。
 */
export function deriveReportSigningKey(signNonce: string, sessionSalt: string): Buffer {
  if (signNonce.length === 0) {
    throw new RangeError('signNonce must be provided by the login session');
  }
  if (sessionSalt.length === 0) {
    throw new RangeError('sessionSalt must be provided by the login session');
  }
  const derived = hkdfSync(
    'sha256',
    Buffer.from(signNonce, 'utf8'),
    Buffer.from(sessionSalt, 'utf8'),
    SIGNING_KEY_INFO,
    SIGNING_KEY_LENGTH_BYTES,
  );
  return Buffer.from(derived);
}

/**
 * Pure HMAC-SHA256 over an already-built canonical string with an explicit key.
 * Exists so fixed test vectors can be reproduced from a fixed nonce/salt pair
 * without changing the signature or behaviour of computeChecksum().
 */
export function computeChecksumWithKey(canonicalString: string, derivedKey: Buffer): string {
  return createHmac('sha256', derivedKey).update(canonicalString, 'utf8').digest('hex');
}

/** 计算 checksum，返回 64 位小写 hex。 */
export function computeChecksum(report: CanonicalReport, derivedKey: Buffer): string {
  return computeChecksumWithKey(buildCanonicalString(report), derivedKey);
}

/** 号码归一化：去首尾空白、去 +86 / 86 前缀、去空格与横线；返回盲索引输入串。 */
export function normalizePhoneForHash(rawPhone: string): string {
  let normalized = rawPhone.trim();
  if (normalized.startsWith('+86')) {
    normalized = normalized.slice(3);
  } else if (normalized.startsWith('86') && normalized.length > 11) {
    normalized = normalized.slice(2);
  }
  return normalized.replace(/[\s-]/g, '');
}

/**
 * Fixed known-answer vectors for cross-language verification (QA C10.7).
 *
 * These two constants are TEST-ONLY fixed material. Production signing nonces
 * are always issued by GET /auth/nonce and are never hardcoded.
 *
 * expectedCanonical is built with the ASCII-ascending field order in
 * CANONICAL_FIELDS, joined as "field=value" with "|"; null becomes an empty
 * string, booleans become "true"/"false", numbers use String(value).
 *
 * expectedChecksum was produced by actually running HKDF + HMAC, not by hand.
 * Recompute with Python stdlib (HKDF-SHA256, RFC 5869, L=32 so one T(1) block):
 *   prk       = hmac.new(salt.encode("utf-8"), nonce.encode("utf-8"), hashlib.sha256).digest()
 *   key       = hmac.new(prk, info.encode("utf-8") + b"\x01", hashlib.sha256).digest()[:32]
 *   canonical = "|".join("%s=%s" % (f, norm(v)) for f, v in ordered_fields)
 *   checksum  = hmac.new(key, canonical.encode("utf-8"), hashlib.sha256).hexdigest()
 * where info = SIGNING_KEY_INFO, nonce = CHECKSUM_TEST_NONCE,
 * salt = CHECKSUM_TEST_SALT. Node equivalent: hkdfSync("sha256", ikm, salt,
 * info, 32) then createHmac("sha256", key).update(canonical, "utf8").
 * The independent executable check is tests/test_algorithm_vectors.py.
 */
export const CHECKSUM_TEST_NONCE = 'km-test-nonce-2.1.0-fixed' as const;
export const CHECKSUM_TEST_SALT = 'km-test-salt-2.1.0-fixed' as const;

export interface CanonicalTestVector {
  readonly input: CanonicalReport;
  readonly expectedCanonical: string;
  readonly expectedChecksum: string;
}

export const CANONICAL_TEST_VECTORS: readonly CanonicalTestVector[] = [
  {
    input: {
      callDateMs: 1730000000123,
      callToken: 'tk-20261112-0001',
      customerId: 2001,
      dataSource: 'CALLLOG_ANDROID',
      deviceId: 'dev-pixel-001',
      direction: 'OUTGOING',
      durationSec: 45,
      offline: false,
      phoneHash: 'a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718',
      salesId: 1001,
    },
    expectedCanonical:
      'callDateMs=1730000000123|callToken=tk-20261112-0001|customerId=2001|dataSource=CALLLOG_ANDROID|deviceId=dev-pixel-001|direction=OUTGOING|durationSec=45|offline=false|phoneHash=a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718|salesId=1001',
    expectedChecksum: '271549b337e287a0270dbac8384280545f7350335aae17600ab623555c62d465',
  },
  {
    input: {
      callDateMs: 1765000000456,
      callToken: 'tk-20261206-0002',
      customerId: null,
      dataSource: 'APP_TIMER_ANDROID',
      deviceId: 'dev-pixel-002',
      direction: 'INCOMING',
      durationSec: 180,
      offline: true,
      phoneHash: '0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978',
      salesId: 2048,
    },
    expectedCanonical:
      'callDateMs=1765000000456|callToken=tk-20261206-0002|customerId=|dataSource=APP_TIMER_ANDROID|deviceId=dev-pixel-002|direction=INCOMING|durationSec=180|offline=true|phoneHash=0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978|salesId=2048',
    expectedChecksum: '65d93558182f5c3c21b85091476f467cff6e9c785bb9fecdc77370c3c2e34958',
  },
] as const;
