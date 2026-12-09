/** 用户模块：实体 + 服务 + 控制器；DataScope 与事件总线由 AppModule 全局提供。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from '../customer/customer.entity';
import { OperationLogEntity } from './operation-log.entity';
import { SysUserEntity } from './user.entity';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { LogService } from './log.service';
import { LogController } from './log.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SysUserEntity, CustomerEntity, OperationLogEntity])],
  controllers: [UserController, LogController],
  providers: [UserService, LogService],
  exports: [UserService, LogService, TypeOrmModule],
})
export class UserModule {}
