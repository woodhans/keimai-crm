/**
 * 应用根模块（T-01 骨架）。
 * 仅装配配置、主从数据源与健康检查；业务领域模块由 T-03 起按契约增量接入。
 */

import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG } from './config/app.config';
import { createTypeOrmOptions } from './config/database.config';
import { BizExceptionFilter } from './common/filters/biz-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { DataScopeInterceptor } from './common/interceptors/data-scope.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { CommonModule } from './common/common.module';
import { AuthModule } from './modules/auth/auth.module';
import { UserModule } from './modules/user/user.module';
import { CustomerModule } from './modules/customer/customer.module';
import { PoolModule } from './modules/pool/pool.module';
import { ReturnModule } from './modules/return/return.module';
import { TagModule } from './modules/tag/tag.module';
import { FollowUpModule } from './modules/follow-up/follow-up.module';
import { ThresholdModule } from './modules/threshold/threshold.module';
import { CallModule } from './modules/call/call.module';
import { TemplateModule } from './modules/template/template.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { WebsocketModule } from './modules/websocket/websocket.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { Public } from './common/decorators/public.decorator';

interface HealthPayload {
  readonly status: 'ok';
  readonly version: string;
  readonly timezone: string;
  readonly apiOffset: string;
  readonly wallClock: string;
}

@Controller('health')
export class HealthController {
  /** 只返回业务载荷；{code,message,data} 信封由全局 ResponseInterceptor 统一包裹。 */
  @Public()
  @Get()
  public check(): HealthPayload {
    return {
      status: 'ok',
      version: '2.1.0',
      timezone: APP_CONFIG.TIMEZONE,
      apiOffset: APP_CONFIG.API_OFFSET,
      wallClock: new Date().toLocaleString('sv-SE', { timeZone: APP_CONFIG.TIMEZONE }),
    };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
      expandVariables: true,
    }),
    TypeOrmModule.forRootAsync({
      useFactory: () => createTypeOrmOptions(),
    }),
    AuthModule,
    UserModule,
    CustomerModule,
    PoolModule,
    ReturnModule,
    TagModule,
    FollowUpModule,
    ThresholdModule,
    // 公共基础设施（Redis/EventBus/加密/锁/存储）由 @Global() CommonModule 统一导出，
    // 所有业务模块可直接注入；不再在根模块 providers 重复声明。
    CommonModule,
    CallModule,
    TemplateModule,
    PerformanceModule,
    DashboardModule,
    WebsocketModule,
    SchedulerModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: BizExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: DataScopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
