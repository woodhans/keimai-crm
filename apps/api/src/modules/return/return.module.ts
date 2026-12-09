/** 回流模块：回流记录 / 冷却 / 无效触达 / 系统标签，四表同一事务。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from '../customer/customer.entity';
import { CustomerSystemTagEntity } from '../tag/customer-system-tag.entity';
import { CustomerInvalidTouchEntity } from './customer-invalid-touch.entity';
import { PoolCooldownEntity } from './pool-cooldown.entity';
import { PoolReturnRecordEntity } from './pool-return-record.entity';
import { ReturnService } from './return.service';
import { ReturnController } from './return.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PoolReturnRecordEntity,
      PoolCooldownEntity,
      CustomerInvalidTouchEntity,
      CustomerSystemTagEntity,
      CustomerEntity,
    ]),
  ],
  controllers: [ReturnController],
  providers: [ReturnService],
  exports: [ReturnService, TypeOrmModule],
})
export class ReturnModule {}
