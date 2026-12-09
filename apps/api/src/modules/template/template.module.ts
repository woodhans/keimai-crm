/** 模板模块。依赖全局 EventBus / MinIO / RedisLock；share 契约只 import。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperationLogEntity } from '../user/operation-log.entity';
import { TemplateEntity } from './template.entity';
import { TemplateAttachmentEntity } from './template-attachment.entity';
import { TemplateChangeLogEntity } from './template-change-log.entity';
import { TemplateService } from './template.service';
import { OwnershipTransferService } from './ownership-transfer.service';
import { SignedUrlService } from './signed-url.service';
import { TemplateController } from './template.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TemplateEntity,
      TemplateAttachmentEntity,
      TemplateChangeLogEntity,
      OperationLogEntity,
    ]),
  ],
  controllers: [TemplateController],
  providers: [TemplateService, OwnershipTransferService, SignedUrlService],
  exports: [TemplateService, OwnershipTransferService],
})
export class TemplateModule {}
