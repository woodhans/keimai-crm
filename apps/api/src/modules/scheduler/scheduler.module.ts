/** 定时任务模块：J-01 / J-02，均幂等且只用 @Cron（零 setInterval）。 */

import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PerformanceModule } from '../performance/performance.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { MonthlyDraftJob } from './jobs/monthly-draft.job';
import { DailySnapshotJob } from './jobs/daily-snapshot.job';

@Module({
  imports: [ScheduleModule.forRoot(), PerformanceModule, DashboardModule],
  providers: [MonthlyDraftJob, DailySnapshotJob],
  exports: [MonthlyDraftJob, DailySnapshotJob],
})
export class SchedulerModule {}
