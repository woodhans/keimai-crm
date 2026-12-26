/** WebSocket 模块：只声明网关，事件总线来自全局 provider。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { SysUserEntity } from '../user/user.entity';
import { EventsGateway } from './events.gateway';

@Module({
  // JwtAuthGuard 由 AuthModule 导出；WS 握手与 HTTP 共用同一 JWT/黑名单校验实现。
  imports: [AuthModule, TypeOrmModule.forFeature([SysUserEntity])],
  providers: [EventsGateway],
  exports: [EventsGateway],
})
export class WebsocketModule {}
