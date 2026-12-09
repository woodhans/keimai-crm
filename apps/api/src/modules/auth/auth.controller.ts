/** 认证入口：login / refresh / nonce，统一由全局 ResponseInterceptor 包信封。 */

import { Body, Controller, Get, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { LoginRequest, RefreshRequest } from './auth.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { AuthenticatedUser } from '../../common/guards/roles.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  public login(@Body() body: LoginRequest): Promise<unknown> {
    return this.auth.login(body.account, body.password);
  }

  @Public()
  @Post('refresh')
  public refresh(@Body() body: RefreshRequest): Promise<unknown> {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @Get('nonce')
  public nonce(): unknown {
    return this.auth.nonce();
  }

  /** 登出：把当前 access tokenId 拉黑（Redis 黑名单即时失效）。 */
  @Post('logout')
  public logout(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.auth.logout(user.tokenId);
  }
}
