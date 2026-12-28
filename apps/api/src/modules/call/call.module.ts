/** 通话模块：依赖 ThresholdModule（签发阈值快照），导出服务供绩效批次复用。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThresholdModule } from '../threshold/threshold.module';
import { CustomerEntity } from '../customer/customer.entity';
import { OperationLogEntity } from '../user/operation-log.entity';
import { SysUserEntity } from '../user/user.entity';
import { CallRecordingEntity, CallTokenLedgerEntity, CallSessionEntity } from './call.entity';
import { CallTokenService } from './call-token.service';
import { CallReportService } from './call-report.service';
import { CallController } from './call.controller';

@Module({
  // CallTokenService / CallReportService 注入 CustomerEntity（归属校验），必须在此 forFeature；
  // OperationLogEntity 用于签发令牌时记录明文手机号下发留痕；
  // SysUserEntity 用于主管通话数据范围解析（supervisor_id，ISSUE-005）。
  imports: [
    TypeOrmModule.forFeature([
      CallTokenLedgerEntity,
      CallSessionEntity,
      CallRecordingEntity,
      CustomerEntity,
      OperationLogEntity,
      SysUserEntity,
    ]),
    ThresholdModule,
  ],
  controllers: [CallController],
  providers: [CallTokenService, CallReportService],
  exports: [CallTokenService, CallReportService],
})
export class CallModule {}
