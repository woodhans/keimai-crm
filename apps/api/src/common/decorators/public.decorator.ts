/** 公开端点标记（登录/刷新/nonce/health）。全局 JwtAuthGuard 见到即放行。 */

import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'km:is-public';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
