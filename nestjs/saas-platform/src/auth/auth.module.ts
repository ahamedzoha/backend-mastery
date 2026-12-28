import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createLocalJWKSet } from 'jose';
import { TOKEN_KEYS } from '../shared/auth.guard.js';
import { dbOptions } from '../shared/db.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { signingKeys } from './signing-keys.js';
import { User } from './user.entity.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({ ...dbOptions, entities: [User] }),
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
