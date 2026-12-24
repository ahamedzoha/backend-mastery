import { Module } from '@nestjs/common';
import { AdminGuard, AuthGuard } from './auth.guards.js';
import { ProfilesService } from './profiles.service.js';
import { TokensService } from './tokens.service.js';

// No users here: they live in the week 2 auth service. This module only verifies its tokens
// and looks up display names.
@Module({
  providers: [TokensService, ProfilesService, AuthGuard, AdminGuard],
  exports: [TokensService, ProfilesService, AuthGuard, AdminGuard],
})
export class AuthModule {}
