/**
 * dedup_key 生成（设计 §10.7）。
 * dedup_key = SHA256( UTF8( salesId + "|" + phoneHash + "|" + callDateMs + "|" + durationSec ) )
 * 输出 64 位小写 hex；分隔符固定 "|"；call_session.uk_dedup 唯一。
 * 端侧由同一份 JSON Schema 生成等价实现，禁止各自硬编码拼接顺序。
 */

import { createHash } from 'node:crypto';

export const DEDUP_SEPARATOR = '|' as const;
export const DEDUP_KEY_PATTERN = /^[0-9a-f]{64}$/;

export interface DedupKeyInput {
  readonly salesId: number;
  /** HMAC 盲索引，非手机号明文。 */
  readonly phoneHash: string;
  /** CallLog.DATE 原始 epoch 毫秒。 */
  readonly callDateMs: number;
  /** 接通后时长秒，向下取整。 */
  readonly durationSec: number;
}

/** 生成去重键；输入均为原始值，不做任何舍入或格式化。 */
export function buildDedupKey(input: DedupKeyInput): string {
  const { salesId, phoneHash, callDateMs, durationSec } = input;

  if (!Number.isInteger(salesId) || salesId <= 0) {
    throw new RangeError('salesId must be a positive integer');
  }
  if (!DEDUP_KEY_PATTERN.test(phoneHash)) {
    throw new RangeError('phoneHash must be a 64-char lowercase hex string');
  }
  if (!Number.isInteger(callDateMs) || callDateMs < 0) {
    throw new RangeError('callDateMs must be a non-negative integer');
  }
  if (!Number.isInteger(durationSec) || durationSec < 0) {
    throw new RangeError('durationSec must be a non-negative integer');
  }

  const material = [String(salesId), phoneHash, String(callDateMs), String(durationSec)].join(
    DEDUP_SEPARATOR,
  );

  return createHash('sha256').update(material, 'utf8').digest('hex');
}

/** 校验去重键格式。 */
export function isDedupKey(value: string): boolean {
  return DEDUP_KEY_PATTERN.test(value);
}

/** 生成任意文本的 SHA256 hex，供迁移快照内容一致性校验复用。 */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Fixed known-answer vectors for cross-language verification (QA C10.7).
 *
 * Every expectedDedupKey below was produced by actually running SHA256, not by
 * hand. Recompute with Python stdlib:
 *   material = "|".join([str(salesId), phoneHash, str(callDateMs), str(durationSec)])
 *   expected = hashlib.sha256(material.encode("utf-8")).hexdigest()
 * The independent executable check is tests/test_algorithm_vectors.py.
 * If the algorithm changes, regenerate these values; never edit the hex by hand.
 */
export interface DedupTestVector {
  readonly salesId: number;
  readonly phoneHash: string;
  readonly callDateMs: number;
  readonly durationSec: number;
  readonly expectedDedupKey: string;
}

export const DEDUP_TEST_VECTORS: readonly DedupTestVector[] = [
  {
    salesId: 1001,
    phoneHash: 'a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718',
    callDateMs: 1730000000123,
    durationSec: 45,
    expectedDedupKey: '25ba374134b2becb3cb1b9d7960af7be536c2e6bb18120a24bc3b92abbed7c69',
  },
  {
    salesId: 2048,
    phoneHash: '0f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a69780f1e2d3c4b5a6978',
    callDateMs: 1765000000456,
    durationSec: 180,
    expectedDedupKey: '298182378bad0092d0c03940862f941fd1013a2c93b83c2b408d52fbf14c3823',
  },
] as const;
