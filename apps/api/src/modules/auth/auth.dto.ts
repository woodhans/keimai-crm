/** 认证 DTO。所有字段 class-validator 校验，未知字段由白名单 DTO 天然丢弃。 */

import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  public account!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  public password!: string;
}

export class RefreshRequest {
  @IsString()
  @IsNotEmpty()
  public refreshToken!: string;
}

export interface LoginResponse {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly user: {
    readonly id: number;
    readonly account: string;
    readonly role: string;
  };
}

export interface NonceResponse {
  readonly nonce: string;
  readonly info: string;
  readonly issuedAt: string;
}
