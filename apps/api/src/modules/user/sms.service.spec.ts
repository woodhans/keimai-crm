/** CH-29 短信配置与阿里云 RPC 签名单测（纯函数，无网络）。 */

import { describe, expect, it } from 'vitest';
import { isSmsProductionReady, loadSmsConfig } from '../../config/sms.config';
import { buildStringToSign, percentEncode } from './sms.service';

describe('loadSmsConfig — CH-29 阿里云短信配置', () => {
  it('全部留空时进入开发模式（未就绪）', () => {
    const cfg = loadSmsConfig({});
    expect(isSmsProductionReady(cfg)).toBe(false);
    expect(cfg.regionId).toBe('cn-hangzhou');
    expect(cfg.templateParam).toBe('code');
    expect(cfg.codeTtlSeconds).toBe(300);
    expect(cfg.resendSeconds).toBe(60);
    expect(cfg.codeLength).toBe(6);
  });

  it('CHANGE_ME 视为未配置，不误入真实发送', () => {
    const cfg = loadSmsConfig({
      ALIYUN_SMS_ACCESS_KEY_ID: 'CHANGE_ME',
      ALIYUN_SMS_ACCESS_KEY_SECRET: 'secret',
      ALIYUN_SMS_SIGN_NAME: 'sign',
      ALIYUN_SMS_TEMPLATE_CODE: 'SMS_1',
    });
    expect(isSmsProductionReady(cfg)).toBe(false);
  });

  it('四项齐全即生产就绪，且自定义 TTL / 位数生效', () => {
    const cfg = loadSmsConfig({
      ALIYUN_SMS_ACCESS_KEY_ID: 'ak',
      ALIYUN_SMS_ACCESS_KEY_SECRET: 'sk',
      ALIYUN_SMS_SIGN_NAME: '客脉',
      ALIYUN_SMS_TEMPLATE_CODE: 'SMS_100',
      SMS_CODE_TTL_SECONDS: '120',
      SMS_CODE_LENGTH: '4',
    });
    expect(isSmsProductionReady(cfg)).toBe(true);
    expect(cfg.codeTtlSeconds).toBe(120);
    expect(cfg.codeLength).toBe(4);
  });
});

describe('阿里云 RPC 签名纯函数', () => {
  it('percentEncode 遵循 RFC3986（空格 %20，不为 +）', () => {
    expect(percentEncode("a b!c'd(e)f*g/")).toBe('a%20b%21c%27d%28e%29f%2Ag%2F');
  });

  it('StringToSign 按 key 排序且双编码 query', () => {
    const sign = buildStringToSign({ B: '2', A: '1' });
    const expected = `POST&%2F&${percentEncode('A=1&B=2')}`;
    expect(sign).toBe(expected);
  });

  it('不同参数顺序得到相同签名串（排序稳定性）', () => {
    expect(buildStringToSign({ A: '1', B: '2' })).toBe(
      buildStringToSign({ B: '2', A: '1' }),
    );
  });
});
