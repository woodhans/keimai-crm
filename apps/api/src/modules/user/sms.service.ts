/**
 * CH-29 短信验证码服务：Redis 存验证码 + 重发限流，阿里云 dysmsapi RPC 真实发送。
 *
 * 设计要点：
 *  1. 发送前用 SET NX EX 抢重发锁，命中即 42904，避免短信轰炸。
 *  2. 验证码与重发锁分开存：验证码 TTL 300s，重发锁 TTL 60s；
 *     验证成功后立即 DEL 验证码，保证一次性消费。
 *  3. 阿里云参数未配置时进入开发模式：日志打印 + 响应回传 devCode；
 *     参数齐全后走真实短信，响应绝不回传验证码。
 *  4. 不引入阿里云 SDK：RPC 签名用 node:crypto HMAC-SHA1 自行实现，避免镜像依赖膨胀。
 */

import { createHmac, randomInt, randomUUID } from 'node:crypto';
import https from 'node:https';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { ERROR_CODE } from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import { REDIS_CLIENT } from '../../common/events/event-bus.service';
import {
  isSmsProductionReady,
  loadSmsConfig,
  type SmsConfig,
} from '../../config/sms.config';

/** 阿里云 RPC 百分号编码：encodeURIComponent 后再替换 RFC3986 保留字符。 */
export function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

/** 构造阿里云 RPC StringToSign；抽成纯函数便于单测。 */
export function buildStringToSign(params: Readonly<Record<string, string>>): string {
  const canonical = Object.keys(params)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(params[key] ?? '')}`)
    .join('&');
  return `POST&${percentEncode('/')}&${percentEncode(canonical)}`;
}

export interface SendCodeResult {
  readonly expiresIn: number;
  /** 仅开发模式返回；生产模式恒 undefined。 */
  readonly devCode?: string;
}

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly config: SmsConfig;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {
    this.config = loadSmsConfig();
  }

  /** 发送验证码：先抢重发锁，再生成、存库、按模式发送。 */
  public async sendCode(phone: string): Promise<SendCodeResult> {
    const resendKey = `km:sms:resend:${phone}`;
    const locked = await this.redis.set(
      resendKey,
      '1',
      'EX',
      this.config.resendSeconds,
      'NX',
    );
    if (locked !== 'OK') throw new BizException(ERROR_CODE.SMS_SEND_TOO_FREQUENT);

    const code = this.generateCode();
    const codeKey = `km:sms:code:${phone}`;
    await this.redis.set(codeKey, code, 'EX', this.config.codeTtlSeconds);

    if (!isSmsProductionReady(this.config)) {
      // 开发模式：不调外网，日志 + 响应回传，便于本地/联调闭环。
      this.logger.warn(`[DEV SMS] phone=${phone} code=${code} (Aliyun SMS not configured)`);
      return { expiresIn: this.config.codeTtlSeconds, devCode: code };
    }

    try {
      await this.sendViaAliyun(phone, code);
    } catch (error) {
      // 发送失败时清掉 Code 与重发锁，允许用户立刻重试。
      await this.redis.del(codeKey, resendKey);
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Aliyun SendSms failed: ${message}`);
      throw new BizException(ERROR_CODE.SMS_SEND_FAILED);
    }
    return { expiresIn: this.config.codeTtlSeconds };
  }

  /** 校验并一次性消费验证码。 */
  public async verifyCode(phone: string, code: string): Promise<void> {
    const key = `km:sms:code:${phone}`;
    const stored = await this.redis.get(key);
    if (stored === null || stored.length === 0) {
      throw new BizException(ERROR_CODE.SMS_CODE_EXPIRED);
    }
    if (stored !== code.trim()) throw new BizException(ERROR_CODE.SMS_CODE_INVALID);
    await this.redis.del(key);
  }

  /** 随机 6 位数字，首位不为 0，避免前导零带来展示歧义。 */
  private generateCode(): string {
    const { codeLength } = this.config;
    const first = randomInt(1, 10).toString();
    let rest = '';
    for (let i = 1; i < codeLength; i += 1) rest += randomInt(0, 10).toString();
    return first + rest;
  }

  /** 阿里云 SendSms RPC 调用（原生 https，零 SDK 依赖）。 */
  private async sendViaAliyun(phone: string, code: string): Promise<void> {
    const cfg = this.config;
    const params: Record<string, string> = {
      Action: 'SendSms',
      Format: 'JSON',
      RegionId: cfg.regionId,
      PhoneNumbers: phone,
      SignName: cfg.signName,
      SignatureMethod: 'HMAC-SHA1',
      SignatureNonce: randomUUID(),
      SignatureVersion: '1.0',
      TemplateCode: cfg.templateCode,
      TemplateParam: JSON.stringify({ [cfg.templateParam]: code }),
      Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      AccessKeyId: cfg.accessKeyId,
      Version: '2017-05-25',
    };
    // ★ 签名串与实际 POST body 必须用同一套 RFC3986 编码（空格 %20 而非 +），
    //   否则服务端重算签名不一致，恒返回 SignatureDoesNotMatch。
    const canonicalPairs = Object.keys(params)
      .sort()
      .map((key) => `${percentEncode(key)}=${percentEncode(params[key] ?? '')}`);
    const canonicalQuery = canonicalPairs.join('&');
    const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonicalQuery)}`;
    const signature = createHmac('sha1', `${cfg.accessKeySecret}&`)
      .update(stringToSign)
      .digest('base64');
    const body = `${canonicalQuery}&Signature=${percentEncode(signature)}`;

    await new Promise<void>((resolve, reject) => {
      const req = https.request(
        {
          hostname: 'dysmsapi.aliyuncs.com',
          path: '/',
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(body),
          },
          timeout: 8000,
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string): void => {
            raw += chunk;
          });
          res.on('end', (): void => {
            try {
              const parsed = JSON.parse(raw) as { Code?: string; Message?: string };
              if (parsed.Code === 'OK') {
                resolve();
                return;
              }
              reject(new Error(`Code=${parsed.Code ?? 'unknown'} Message=${parsed.Message ?? ''}`));
            } catch {
              reject(new Error('Invalid Aliyun SMS response'));
            }
          });
        },
      );
      req.on('timeout', (): void => {
        req.destroy(new Error('Aliyun SMS timeout'));
      });
      req.on('error', (error: Error): void => reject(error));
      req.write(body);
      req.end();
    });
  }
}
