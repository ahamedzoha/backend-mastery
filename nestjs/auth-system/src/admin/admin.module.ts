import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { User } from '../users/user.entity.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';

@Module({
  // AuthModule exports the guards (and the JwtService they need) and RefreshTokensService.
  imports: [TypeOrmModule.forFeature([User, RefreshToken]), AuthModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
