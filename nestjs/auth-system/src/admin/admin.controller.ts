import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard, AuthGuard, type AuthUser } from '../auth/auth.guards.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { idParam } from '../common/validation.js';
import { Role } from '../users/user.entity.js';
import { AdminService, type ListQuery, listQuery } from './admin.service.js';

const roleBody = z.object({ role: z.enum(Role) });

// Every route here needs a logged-in admin. Guards run in order: AuthGuard sets req.user first.
// The role comes from the access token, so a demoted admin keeps access until it expires (15m max).
@Controller('admin/users')
@UseGuards(AuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get()
  list(@Query({ schema: listQuery }) query: ListQuery) {
    return this.admin.list(query);
  }

  @Get(':id')
  get(@Param('id', { schema: idParam }) id: number) {
    return this.admin.get(id);
  }

  @Patch(':id')
  setRole(
    @CurrentUser() admin: AuthUser,
    @Param('id', { schema: idParam }) id: number,
    @Body({ schema: roleBody }) body: z.infer<typeof roleBody>,
  ) {
    return this.admin.setRole(admin.id, id, body.role);
  }

  @Delete(':id/sessions')
  @HttpCode(204)
  async revokeSessions(@Param('id', { schema: idParam }) id: number) {
    await this.admin.revokeSessions(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() admin: AuthUser,
    @Param('id', { schema: idParam }) id: number,
  ) {
    await this.admin.remove(admin.id, id);
  }
}
