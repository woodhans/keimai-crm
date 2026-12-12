/**
 * CH-29 阿里云短信配置。
 * 全部参数来自 env，源码零密钥。未配置 AccessKey 时进入开发模式：
 * 验证码只写日志并随响应返回 devCode，便于本地/联调验证；
 * 一旦 AccessKey 齐全即走真实短信，响应不再回传验证码。
 */

export interface SmsConfig {
  readonly accessKeyId: string;
  readonly accessKeySecret: string;
  readonly regionId: string;
  readonly signName: string;
  readonly templateCode: string;
  /** 模板变量名，默认 code（阿里云模板 ${code}）。 */
  readonly templateParam: string;
  /** 验证码 TTL（秒），默认 300。 */
  readonly codeTtlSeconds: number;
  /** 同一手机号重发间隔（秒），默认 60。 */
  readonly resendSeconds: number;
  /** 验证码位数，默认 6。 */
  readonly codeLength: number;
}

function readInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function clean(value: string | undefined): string {
  if (value === undefined) return '';
  const trimmed = value.trim();
  return trimmed === 'CHANGE_ME' ? '' : trimmed;
}

export function loadSmsConfig(env: NodeJS.ProcessEnv = process.env): SmsConfig {
  return {
    accessKeyId: clean(env.ALIYUN_SMS_ACCESS_KEY_ID),
    accessKeySecret: clean(env.ALIYUN_SMS_ACCESS_KEY_SECRET),
    regionId: clean(env.ALIYUN_SMS_REGION_ID) || 'cn-hangzhou',
    signName: clean(env.ALIYUN_SMS_SIGN_NAME),
    templateCode: clean(env.ALIYUN_SMS_TEMPLATE_CODE),
    templateParam: clean(env.ALIYUN_SMS_TEMPLATE_PARAM) || 'code',
    codeTtlSeconds: readInt(env.SMS_CODE_TTL_SECONDS, 300),
    resendSeconds: readInt(env.SMS_RESEND_SECONDS, 60),
    codeLength: readInt(env.SMS_CODE_LENGTH, 6),
  };
}

/** 真实发送所需参数是否齐全；齐全则不再回传 devCode。 */
export function isSmsProductionReady(config: SmsConfig): boolean {
  return (
    config.accessKeyId.length > 0 &&
    config.accessKeySecret.length > 0 &&
    config.signName.length > 0 &&
    config.templateCode.length > 0
  );
}
