/** 阈值模块：配置实体 + 审计实体 + 服务 + 入口。导出服务供 callToken 签发复用。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from '../customer/customer.entity';
import { ThresholdConfigEntity, ThresholdChangeLogEntity } from './threshold.entity';
import { ThresholdChangeLogService } from './threshold-change-log.service';
import { ThresholdService } from './threshold.service';
import { ThresholdController } from './threshold.controller';

@Module({
  // ThresholdService 注入 CustomerEntity（归属有效性校验），必须在此 forFeature。
  imports: [
    TypeOrmModule.forFeature([ThresholdConfigEntity, ThresholdChangeLogEntity, CustomerEntity]),
  ],
  controllers: [ThresholdController],
  providers: [ThresholdService, ThresholdChangeLogService],
  exports: [ThresholdService, ThresholdChangeLogService],
})
export class ThresholdModule {}
