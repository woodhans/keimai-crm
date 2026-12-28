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

  // ★ 提高 JSON body 上限：企查查客户资料 Excel（418KB / 2849 行）在前端解析后
  //   POST 的 JSON 约 742KB，远超 NestJS/express 默认 100kb ⇒ 触发
  //   "request entity too large"，被全局过滤器包成 50001。
  //   bodyParser:false 关闭 Nest 默认 100kb parser，随后手动注册 10mb 的 json/urlencoded，
  //   避免"先注册 100kb、后注册 10mb"的顺序隐患（Nest init 时会再注册默认 parser）。
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  //   注：useBodyParser 定义在 NestApplication 类上，create() 的静态类型 INestApplication
  //   未声明它，故用最小类型断言；运行时该实例确实提供此方法（已核实 prototype）。
  const withParser = app as unknown as {
    useBodyParser: (type: 'json' | 'urlencoded' | 'raw', opts: Record<string, unknown>) => void;
  };
  withParser.useBodyParser('json', { limit: '10mb' });
  withParser.useBodyParser('urlencoded', { limit: '10mb', extended: true });
  // CH-56：通话录音以原始音频二进制上传，body-parser.raw 解析为 Buffer。
  withParser.useBodyParser('raw', { type: 'audio/*', limit: '20mb' });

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
