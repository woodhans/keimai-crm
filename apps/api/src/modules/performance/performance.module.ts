/** 绩效模块：规则、结算、重算审计与调整项。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PerformanceRuleEntity,
  PerformanceResultEntity,
  PerformanceRecalcLogEntity,
  PerformanceAdjustmentEntity,
} from './performance.entity';
import { RuleService } from './rule.service';
import { PerformanceService } from './performance.service';
import { PerformanceController } from './performance.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PerformanceRuleEntity,
      PerformanceResultEntity,
      PerformanceRecalcLogEntity,
      PerformanceAdjustmentEntity,
    ]),
  ],
  controllers: [PerformanceController],
  providers: [RuleService, PerformanceService],
  exports: [RuleService, PerformanceService],
})
export class PerformanceModule {}
