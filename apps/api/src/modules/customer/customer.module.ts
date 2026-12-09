/** 客户模块。公共骨架（事件/加密/审计）由 AppModule 全局提供。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperationLogEntity } from '../user/operation-log.entity';
import { SysUserEntity } from '../user/user.entity';
import { CustomerEntity } from './customer.entity';
import { CustomerService } from './customer.service';
import { CustomerController } from './customer.controller';

@Module({
  // SysUserEntity 只读：列表 / 详情要把 owner_id 换成业务员姓名展示。
  imports: [TypeOrmModule.forFeature([CustomerEntity, OperationLogEntity, SysUserEntity])],
  controllers: [CustomerController],
  providers: [CustomerService],
  exports: [CustomerService],
})
export class CustomerModule {}
