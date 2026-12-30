import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createLocalJWKSet } from 'jose';
import { TOKEN_KEYS } from '../shared/auth.guard.js';
import { serviceDbOptions } from '../shared/db.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { signingKeys } from './signing-keys.js';
import { Tenant } from './tenant.entity.js';
import { User } from './user.entity.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...serviceDbOptions('saas_auth'),
      entities: [Tenant, User],
    }),
    TypeOrmModule.forFeature([User]),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    // This service has the key itself, so nothing to fetch. The factory runs at startup, so the
    // service refuses to start without a good JWT_PRIVATE_KEY.
    {
      provide: TOKEN_KEYS,
      useFactory: () => createLocalJWKSet(signingKeys().jwks),
    },
  ],
})
export class AuthModule {}
