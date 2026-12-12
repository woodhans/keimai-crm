/**
 * CH-29 个人中心入口：GET /me、POST /me/password、POST /me/phone/code、POST /me/phone。
 * 所有已登录角色（含 SALES）可访问自己的个人信息；不经过 UserController 的 SUPERVISOR 门槛。
 */

import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';
import { ProfileService } from './profile.service';
import {
  BindPhoneRequest,
  ChangePasswordRequest,
  SendSmsCodeRequest,
} from './profile.dto';

@Controller('me')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  public me(@CurrentUser() actor: AuthenticatedUser): Promise<unknown> {
    return this.profile.me(actor.id);
  }

  @Post('password')
  public changePassword(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: ChangePasswordRequest,
  ): Promise<unknown> {
    return this.profile.changePassword(actor.id, body);
  }

  @Post('phone/code')
  public sendPhoneCode(@Body() body: SendSmsCodeRequest): Promise<unknown> {
    return this.profile.sendPhoneCode(body.phone);
  }

  @Post('phone')
  public bindPhone(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: BindPhoneRequest,
  ): Promise<unknown> {
    return this.profile.bindPhone(actor.id, body);
  }
}
