/** 标签模块：字典 + 系统标签（只读）+ 业务标签。 */

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TagDictionaryEntity } from './tag-dictionary.entity';
import { CustomerSystemTagEntity } from './customer-system-tag.entity';
import { CustomerBizTagEntity } from './customer-biz-tag.entity';
import { TagService } from './tag.service';
import { CustomerTagController, TagController } from './tag.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([TagDictionaryEntity, CustomerSystemTagEntity, CustomerBizTagEntity]),
  ],
  controllers: [TagController, CustomerTagController],
  providers: [TagService],
  exports: [TagService, TypeOrmModule],
})
export class TagModule {}
