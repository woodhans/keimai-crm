/**
 * callToken 签发服务端权威快照。
 * issuedAt / snapshotRetainUntil 使用固定时钟函数，便于单测与跨语言比对。
 *
 * ★ 号码来源权威（V2.1.4 / CH-21）：
 *   - 明文手机号：customer.phone_enc（AES-256-GCM）解密，签发时一次性下发，并写 sys_operation_log；
 *   - 盲索引：customer.phone_hash（HMAC-SHA256），端侧上报必须原样回带，否则 40913；
 *   - 端侧请求里的 phoneHash 仅兼容旧端，**不写入台账**，杜绝伪造上报号码。
 */

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import {
  CONFIG_KEYS,
  ERROR_CODE,
  EVENT_NAME,
  ROLE,
  findConfigDefault,
  type CallTokenResponse,
  type ConfigKey,
} from '@keimai/shared';
import { BizException } from '../../common/filters/biz.exception';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { EventBusService } from '../../common/events/event-bus.service';
import { AesGcmService } from '../../common/crypto/aes-gcm.service';
import { HmacBlindIndexService } from '../../common/crypto/hmac-blind-index.service';
import { CustomerEntity } from '../customer/customer.entity';
import { OperationLogEntity } from '../user/operation-log.entity';
import { ThresholdService } from '../threshold/threshold.service';
import { CallTokenLedgerEntity } from './call.entity';
import type { CallTokenQuery } from './call.dto';

const TOKEN_TTL_MS = 300 * 1000;
const SNAPSHOT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function configNumber(key: ConfigKey): number {
  const found = findConfigDefault(key);
  const value = found === undefined ? Number.NaN : Number(found.value);
  return Number.isFinite(value) ? value : 0;
}

@Injectable()
export class CallTokenService {
  private readonly logger = new Logger(CallTokenService.name);

  constructor(
    @InjectRepository(CallTokenLedgerEntity)
    private readonly tokens: Repository<CallTokenLedgerEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(OperationLogEntity)
    private readonly logs: Repository<OperationLogEntity>,
    private readonly thresholds: ThresholdService,
    private readonly aes: AesGcmService,
    private readonly blind: HmacBlindIndexService,
    private readonly events: EventBusService,
  ) {}

  /** V2.3：有效手机号（解密）与更多电话（明文）分组，均为该客户可拨打号码。 */
  private resolvePhoneGroups(customer: CustomerEntity): {
    readonly mobile: readonly string[];
    readonly more: readonly string[];
  } {
    const split = (value: string | null): readonly string[] =>
      value === null
        ? []
        : value
            .split(';')
            .map((phone) => phone.trim())
            .filter((phone) => phone.length > 0);
    return {
      mobile: split(this.aes.decrypt(customer.phoneEnc.toString('utf8'))),
      more: split(customer.morePhones ?? null),
    };
  }

  /** 签发一次性令牌；阈值快照来自当前生效配置，签发后不再随配置变化。 */
  public async issue(input: CallTokenQuery, user: AuthenticatedUser): Promise<CallTokenResponse> {
    let customerId: number | null;
    let phone: string;
    let phoneHash: string;

    if (input.customerId === null) {
      // CH-49：APP 拨号键盘手动输入，schema 已校验 11 位手机号；按盲索引反查是否已有客户。
      phone = input.phone ?? '';
      phoneHash = this.blind.blindIndex(phone);
      const matched = await this.customers.findOne({ where: { phoneHash } });
      customerId = matched?.id ?? null;
    } else {
      const customer = await this.customers.findOne({ where: { id: input.customerId } });
      if (customer === null) throw new BizException(ERROR_CODE.NOT_FOUND);
      if (customer.ownerId !== user.id && user.role !== ROLE.ADMIN && user.role !== ROLE.SUPERVISOR) {
        throw new BizException(ERROR_CODE.DATA_SCOPE_FORBIDDEN);
      }
      customerId = customer.id;

      // V2.3：销售可指定号码；号码必须来自该客户的手机号/更多电话集合，盲索引按所选号码重算。
      let groups: { readonly mobile: readonly string[]; readonly more: readonly string[] };
      try {
        groups = this.resolvePhoneGroups(customer);
      } catch {
        throw new BizException(ERROR_CODE.INTERNAL_ERROR);
      }
      const first = groups.mobile[0] ?? groups.more[0];
      if (first === undefined) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
      phone = first;
      if (input.phoneIndex !== undefined) {
        const indexed = groups.mobile[input.phoneIndex - 1];
        if (indexed === undefined) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
        phone = indexed;
      } else if (input.phone?.trim() !== undefined && input.phone.trim() !== '') {
        const requested = input.phone.trim();
        const normalize = (value: string): string => value.replace(/[\s-]/g, '');
        const allCandidates = [...groups.mobile, ...groups.more];
        const matched = allCandidates.find(
          (candidate) => candidate === requested || normalize(candidate) === normalize(requested),
        );
        if (matched !== undefined) {
          phone = matched;
        } else if (requested.includes('*')) {
          // 兼容旧版 APP（build7 及以前）把脱敏串当真实号码回传：
          const maskedMatch = allCandidates.find(
            (candidate) => AesGcmService.mask(candidate) === requested,
          );
          if (maskedMatch === undefined) throw new BizException(ERROR_CODE.VALIDATION_FAILED);
          phone = maskedMatch;
        } else {
          throw new BizException(ERROR_CODE.VALIDATION_FAILED);
        }
      }
      phoneHash = this.blind.blindIndex(phone);
    }

    await this.audit(user.id, 'CALL_TOKEN_ISSUE_PLAIN_PHONE', customerId, {
      customerId,
      deviceId: input.deviceId,
      appVersion: input.appVersion,
      clientRequestId: input.clientRequestId,
      phoneMask: AesGcmService.mask(phone),
      sourceSim: input.sourceSim ?? null,
      manualDial: input.customerId === null,
    });

    const effective = await this.thresholds.effectiveForToken(customerId);
    const issuedAt = new Date();
    const ttlSec = configNumber(CONFIG_KEYS.TOKEN_TTL_SEC) || 300;
    const retainDays = configNumber(CONFIG_KEYS.TOKEN_SNAPSHOT_RETENTION_DAYS) || 30;
    const callToken = randomBytes(32).toString('hex');

    const row = this.tokens.create({
      callToken,
      salesId: user.id,
      sourceSim: input.sourceSim ?? null,
      customerId,
      phoneHash,
      salesNameSnapshot: user.account,
      thresholdSnapshotSec: effective.sec,
      thresholdLevel: effective.level,
      thresholdConfigId: effective.configId,
      issuedAt,
      activeExpiresAt: new Date(issuedAt.getTime() + ttlSec * 1000),
      snapshotRetainUntil: new Date(issuedAt.getTime() + retainDays * 24 * 60 * 60 * 1000),
      status: 'ISSUED',
      usedAt: null,
      appVersion: input.appVersion,
      deviceId: input.deviceId,
    });
    await this.tokens.save(row);

    // CH-68：仅业务员/主管拨号时推送跳转事件；管理员拨号不产生 call.dialing，
    // 管理员 PC 绝不因任何拨号跳转客户详情。
    // CH-53：关联客户时向同账号 PC 推送拨号事件（用户房间隔离）；载荷不含明文手机号。
    // 推送失败不阻断呼叫主链路，仅记 warn。
    if (customerId !== null && user.role !== ROLE.ADMIN) {
      try {
        await this.events.publish(
          EVENT_NAME.CALL_DIALING,
          { type: 'USER', id: user.id },
          {
            salesId: user.id,
            customerId,
            callToken,
            sourceSim: input.sourceSim ?? null,
            issuedAt: issuedAt.toISOString(),
            manualDial: input.customerId === null,
          },
          `call-dialing:${callToken}`,
          issuedAt.toISOString(),
        );
      } catch (error) {
        this.logger.warn(`publish call.dialing failed: ${String(error)}`);
      }
    }

    return {
      callToken,
      customerId,
      phone,
      phoneHash,
      thresholdSnapshotSec: effective.sec,
      thresholdLevel: effective.level,
      issuedAt: issuedAt.toISOString(),
      activeExpiresAt: new Date(issuedAt.getTime() + ttlSec * 1000).toISOString(),
      snapshotRetainUntil: new Date(
        issuedAt.getTime() + retainDays * 24 * 60 * 60 * 1000,
      ).toISOString(),
      salesNameSnapshot: user.account,
    };
  }

  /** 明文号码下发必须留痕（与 customer.detail 的 CUSTOMER_READ_PLAIN_PHONE 同口径）。 */
  private async audit(
    userId: number,
    action: string,
    customerId: number | null,
    detail: Record<string, unknown>,
  ): Promise<void> {
    const log = new OperationLogEntity();
    log.userId = userId;
    log.action = action;
    log.target = 'customer';
    log.bizType = 'CALL';
    log.bizId = customerId;
    log.detail = detail;
    await this.logs.save(log);
  }
}

export { TOKEN_TTL_MS, SNAPSHOT_RETENTION_MS };
