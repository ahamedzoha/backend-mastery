import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard, AuthGuard } from '../auth/auth.guards.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthUser } from '../auth/tokens.service.js';
import { idParam } from '../common/validation.js';
import { RoomsService } from './rooms.service.js';

// Lowercase letters, digits and dashes, like a chat channel name.
const roomBody = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,40}$/, 'Use 1 to 40 letters, digits or dashes'),
});

const historyQuery = z.object({
  before: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

@Controller('rooms')
@UseGuards(AuthGuard)
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Get()
  list() {
    return this.rooms.list();
  }

  @Post()
  create(
    @Body({ schema: roomBody }) body: z.infer<typeof roomBody>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.rooms.create(body.name, user.id);
  }

  // Older messages, a page at a time: pass the oldest id you have as `before`.
  @Get(':id/messages')
  history(
    @Param('id', { schema: idParam }) id: number,
    @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>,
  ) {
    return this.rooms.history(id, query.limit, query.before);
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(AdminGuard)
  async remove(@Param('id', { schema: idParam }) id: number) {
    await this.rooms.remove(id);
  }
}
