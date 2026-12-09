/** 认证模块。JWT 与黑名单守卫为全局 provider，其它模块直接复用。 */

import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { loadJwtConfig } from '../../config/jwt.config';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SysUserEntity } from '../user/user.entity';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([SysUserEntity]),
    JwtModule.register({
      secret: loadJwtConfig().accessSecret,
      signOptions: { expiresIn: loadJwtConfig().accessTtl },
    }),
  ],
  controllers: [AuthController],
  // 黑名单由 @Global() CommonModule 统一提供（Redis 实现）；
  // 此处若再注册一份，会与全局守卫读到不同实例，登出永不生效（已实测）。
  providers: [AuthService, JwtAuthGuard],
  exports: [AuthService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
