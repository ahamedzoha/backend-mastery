import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Ip,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { type AuthUser, AuthGuard } from './auth.guards.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { confirmPage, verifiedPage } from './verify-page.js';

// No role field: Zod drops unknown keys, so nobody can register themselves as ADMIN.
const registerBody = z.object({
  email: z.email().toLowerCase(),
  // argon2 has no 72-byte limit like bcrypt, but a cap stops huge passwords tying up the CPU.
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100),
});

const loginBody = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(1).max(128),
});

const refreshBody = z.object({ refreshToken: z.string().min(1).max(200) });

// base64url only: the GET page puts it into HTML.
const verifyInput = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
});

const forgotBody = z.object({ email: z.email().toLowerCase() });

const resetBody = z.object({
  token: z.string().min(1).max(200),
  password: registerBody.shape.password,
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly refreshTokens: RefreshTokensService,
  ) {}

  @Post('register')
  register(@Body({ schema: registerBody }) body: z.infer<typeof registerBody>) {
    return this.auth.register(body.email, body.password, body.name);
  }

  // Logging in doesn't create anything, so 200 rather than POST's default 201.
  @Post('login')
  @HttpCode(200)
  // @Ip() is req.ip: the client's address (see TRUST_PROXY in main.ts when running behind a proxy).
  login(
    @Body({ schema: loginBody }) body: z.infer<typeof loginBody>,
    @Ip() ip: string,
  ) {
    return this.auth.login(body.email, body.password, ip);
  }

  // No bearer token needed: the access token has usually expired by the time a client calls this.
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body({ schema: refreshBody }) body: z.infer<typeof refreshBody>) {
    return this.auth.refresh(body.refreshToken);
  }

  // 204 even for an unknown token: logging out twice isn't an error.
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Body({ schema: refreshBody }) body: z.infer<typeof refreshBody>,
  ) {
    await this.refreshTokens.revokeSession(body.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async logoutAll(@CurrentUser() user: AuthUser) {
    await this.refreshTokens.revokeAll(user.id);
  }

  // The link in the email. It only shows a button: a GET must not change anything, and mail
  // scanners open links on their own.
  @Get('verify-email')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', "default-src 'none'; form-action 'self'")
  verifyEmailPage(
    @Query({ schema: verifyInput }) query: z.infer<typeof verifyInput>,
  ) {
    return confirmPage(query.token);
  }

  // JSON from API clients, a form post from the page.
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(
    @Body({ schema: verifyInput }) body: z.infer<typeof verifyInput>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.auth.verifyEmail(body.token);
    // The page's form gets a page back; API clients get the user.
    if (req.accepts(['json', 'html']) === 'html') {
      res.type('html');
      return verifiedPage();
    }
    return user;
  }

  @Post('verify-email/resend')
  @HttpCode(204)
  @UseGuards(AuthGuard)
  async resendVerification(@CurrentUser() user: AuthUser, @Ip() ip: string) {
    await this.auth.resendVerification(user.id, ip);
  }

  // Always 204, whether or not the email has an account, so this can't be used to find accounts.
  @Post('forgot-password')
  @HttpCode(204)
  async forgotPassword(
    @Body({ schema: forgotBody }) body: z.infer<typeof forgotBody>,
    @Ip() ip: string,
  ) {
    await this.auth.forgotPassword(body.email, ip);
  }

  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(
    @Body({ schema: resetBody }) body: z.infer<typeof resetBody>,
  ) {
    await this.auth.resetPassword(body.token, body.password);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
