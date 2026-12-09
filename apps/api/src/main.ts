/**
 * NestJS 启动入口。全局时区由容器 TZ=Asia/Shanghai 注入，
 * 此处只做启动装配，不包含任何周期拉取或调度逻辑。
 */

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { loadAppConfig } from './config/app.config';
import { loadJwtConfig, assertSecretsPresent } from './config/jwt.config';

async function bootstrap(): Promise<void> {
  const config = loadAppConfig();
  assertSecretsPresent(loadJwtConfig());

  if (process.env.TZ !== config.timezone) {
    process.env.TZ = config.timezone;
  }

  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.setGlobalPrefix(config.globalPrefix);
  // ★ 必须注册全局 ValidationPipe：所有 DTO 已用 class-validator 声明
  //   （@IsString/@IsNotEmpty/@MaxLength/@IsOptional…），不注册则校验从未生效。
  //
  //   whitelist 必须为 **false**：部分写接口的 DTO 是 shared 提供的 TypeScript
  //   interface（如 CustomerImportRequest / ActionRequest），**没有 class 元数据**，
  //   whitelist:true 会把这些接口的所有字段当作"未知字段"剥掉，导致功能失效。
  //   越权字段由各 service 自行剔除（customer.service.import 会 delete ownerId 等）。
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: false,
      forbidNonWhitelisted: false,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.enableShutdownHooks();

  const logger = new Logger('Bootstrap');
  await app.listen(config.port, '0.0.0.0');
  logger.log(
    `KeiMai API listening on ${config.port}, tz=${config.timezone}, prefix=${config.globalPrefix}`,
  );
}

void bootstrap().catch((error: unknown) => {
  const logger = new Logger('Bootstrap');
  logger.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
