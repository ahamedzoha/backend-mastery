import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { z } from 'zod';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { RefreshTokensService } from '../auth/refresh-tokens.service.js';
import { AppException } from '../common/app.exception.js';
import { Role, User } from '../users/user.entity.js';

export const listQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  role: z.enum(Role).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListQuery = z.infer<typeof listQuery>;

const notFound = () => new AppException(404, 'NOT_FOUND', 'User not found');

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
    private readonly refreshTokens: RefreshTokensService,
  ) {}

  async list({ q, role, page, pageSize }: ListQuery) {
    // Query builder for optional filters (find() throws on undefined where values).
    const qb = this.users.createQueryBuilder('user');
    if (q) {
      // Escape LIKE wildcards, so searching for "50%" or "a_b" matches those characters.
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere('(user.email ILIKE :pattern OR user.name ILIKE :pattern)', {
        pattern,
      });
    }
    if (role) qb.andWhere('user.role = :role', { role });

    const [data, total] = await qb
      .orderBy('user.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return {
      data,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async get(id: number) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw notFound();
    // Rotation revokes the old token, so each live session has exactly one live token.
    const activeSessions = await this.tokens.countBy({
      userId: id,
      revokedAt: IsNull(),
      expiresAt: MoreThan(new Date()),
    });
    // Object.assign, not { ...user }: spreading a class instance drops its prototype.
    return Object.assign(user, { activeSessions });
  }

  // The new role reaches the user's next access token: /auth/refresh reads the role from the database.
  async setRole(adminId: number, id: number, role: Role) {
    this.forbidSelf(adminId, id);
    const { affected } = await this.users.update(id, { role });
    if (!affected) throw notFound();
    return this.users.findOneByOrFail({ id });
  }

  // Force a logout everywhere, e.g. for a stolen laptop or a demoted admin.
  async revokeSessions(id: number) {
    if (!(await this.users.existsBy({ id }))) throw notFound();
    await this.refreshTokens.revokeAll(id);
  }

  // Refresh and email tokens go too (ON DELETE CASCADE in the migrations).
  async remove(adminId: number, id: number) {
    this.forbidSelf(adminId, id);
    const { affected } = await this.users.delete(id);
    if (!affected) throw notFound();
  }

  // Admins can't demote or delete themselves. That keeps at least one admin around:
  // only another admin can remove an admin, and that one stays.
  private forbidSelf(adminId: number, id: number) {
    if (adminId === id) {
      throw new AppException(
        409,
        'CANNOT_MODIFY_SELF',
        "Admins can't change their own role or delete their own account",
      );
    }
  }
}
