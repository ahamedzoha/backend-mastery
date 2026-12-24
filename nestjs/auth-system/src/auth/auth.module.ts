import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity.js';
import { AdminGuard, AuthGuard } from './auth.guards.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { jwtSecret } from './jwt-secret.js';
import { RefreshToken } from './refresh-token.entity.js';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { MailService } from '../mail/mail.service.js';
import { EmailToken } from './email-token.entity.js';
import { EmailTokensService } from './email-tokens.service.js';
import { EmailLimiter } from './email-limiter.js';
import { LoginLimiter } from './login-limiter.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, RefreshToken, EmailToken]),
    // registerAsync runs the factory at startup, after .env is loaded, and fails fast without a secret.
    JwtModule.registerAsync({
      useFactory: () => {
        return {
          secret: jwtSecret(),
          // Short-lived: logout can't revoke an access token, so it should expire soon (N2 adds refresh tokens).
          signOptions: { expiresIn: '15m' },
          verifyOptions: { algorithms: ['HS256'] },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    RefreshTokensService,
    EmailTokensService,
    MailService,
    LoginLimiter,
    EmailLimiter,
    AuthGuard,
    AdminGuard,
  ],
  // Modules that import AuthModule can put AuthGuard on their routes (it needs JwtService),
  // and AdminModule uses RefreshTokensService to force a logout.
  exports: [AuthGuard, AdminGuard, JwtModule, RefreshTokensService],
})
export class AuthModule {}
