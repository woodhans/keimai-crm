/** 公共池模块。系统标签只读来自 TagModule 的实体仓库。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from '../customer/customer.entity';
import { CustomerSystemTagEntity } from '../tag/customer-system-tag.entity';
import { PoolService } from './pool.service';
import { PoolController } from './pool.controller';

@Module({
  imports: [TypeOrmModule.forFeature([CustomerEntity, CustomerSystemTagEntity])],
  controllers: [PoolController],
  providers: [PoolService],
  exports: [PoolService],
})
export class PoolModule {}
