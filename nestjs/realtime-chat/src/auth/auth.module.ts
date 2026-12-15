import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AdminGuard, AuthGuard } from './auth.guards.js';
import { ProfilesService } from './profiles.service.js';
import { TokensService } from './tokens.service.js';

// No users here: they live in the week 2 auth service. This module only verifies its tokens
// and looks up display names.
@Module({
  imports: [
    // registerAsync runs the factory at startup, after .env is loaded, and fails fast without a secret.
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret) throw new Error('JWT_SECRET is not set');
        return { secret, verifyOptions: { algorithms: ['HS256'] } };
      },
    }),
  ],
  providers: [TokensService, ProfilesService, AuthGuard, AdminGuard],
  exports: [TokensService, ProfilesService, AuthGuard, AdminGuard],
})
export class AuthModule {}
