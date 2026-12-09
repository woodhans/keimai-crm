/** 跟进模块。依赖 TagModule（业务标签写入）与全局 EventBusService。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TagModule } from '../tag/tag.module';
import { FollowUpEntity } from './follow-up.entity';
import { FollowUpService } from './follow-up.service';
import { FollowUpController } from './follow-up.controller';

@Module({
  imports: [TypeOrmModule.forFeature([FollowUpEntity]), TagModule],
  controllers: [FollowUpController],
  providers: [FollowUpService],
  exports: [FollowUpService],
})
export class FollowUpModule {}
