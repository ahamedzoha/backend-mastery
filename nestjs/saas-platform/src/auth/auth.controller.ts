import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard, type AuthUser, OwnerGuard } from '../shared/auth.guard.js';
import { CurrentUser } from '../shared/current-user.decorator.js';
import { AuthService } from './auth.service.js';
import { signingKeys } from './signing-keys.js';

const memberBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const registerBody = memberBody.extend({
  company: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // The public key the other services verify our tokens with.
  @Get('.well-known/jwks.json')
  jwks() {
    return signingKeys().jwks;
  }

  @Post('auth/register')
  register(@Body({ schema: registerBody }) body: z.infer<typeof registerBody>) {
    return this.auth.register(body);
  }

  // Logging in doesn't create anything, so 200 rather than POST's default 201.
  @Post('auth/login')
  @HttpCode(200)
  login(@Body({ schema: loginBody }) body: z.infer<typeof loginBody>) {
    return this.auth.login(body.email, body.password);
  }

  @Get('auth/me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Get('auth/members')
  @UseGuards(AuthGuard)
  members(@CurrentUser() user: AuthUser) {
    return this.auth.members(user.tenantId);
  }

  @Post('auth/members')
  @UseGuards(AuthGuard, OwnerGuard)
  addMember(
    @Body({ schema: memberBody }) body: z.infer<typeof memberBody>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.auth.addMember(user.tenantId, body);
  }
}
