import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SignJWT } from 'jose';
import { Repository } from 'typeorm';
import { AppException } from '../shared/app.exception.js';
import type { AuthUser } from '../shared/auth.guard.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { signingKeys } from './signing-keys.js';
import { User } from './user.entity.js';

type NewPerson = { email: string; password: string; name: string };

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Signing up creates a company, with this user as its owner. */
  async register({
    company,
    password,
    ...rest
  }: NewPerson & { company: string }) {
    const { id } = await this.users.save({
      ...rest,
      passwordHash: await hashPassword(password),
      role: 'OWNER',
      // In the same transaction, so a taken email doesn't leave an empty company behind.
      tenant: { name: company },
    });
    // Read it back: what save() returns still has the hash on it.
    const user = await this.me(id);
    return { accessToken: await this.signToken(user), user };
  }

  async login(email: string, password: string) {
    const user = await this.users
      .createQueryBuilder('user')
      .innerJoinAndSelect('user.tenant', 'tenant')
      .addSelect('user.passwordHash')
      .where({ email })
      .getOne();
    // Always verify, even with no user, so both failures take the same time and look the same.
    const ok = await verifyPassword(user?.passwordHash, password);
    if (!user || !ok) {
      throw new AppException(
        401,
        'INVALID_CREDENTIALS',
        'Email or password is incorrect',
      );
    }
    const { passwordHash: _, ...safeUser } = user;
    return { accessToken: await this.signToken(user), user: safeUser };
  }

  async me(id: number) {
    const user = await this.users.findOne({
      where: { id },
      relations: { tenant: true },
    });
    if (!user) throw new AppException(404, 'NOT_FOUND', 'User not found');
    return user;
  }

  // No row-level security on users: logging in has to find a user before their tenant is known.
  // So here the `where` is the only guard, and the tests check it.
  members(tenantId: number) {
    return this.users.find({ where: { tenantId }, order: { id: 'ASC' } });
  }

  async addMember(tenantId: number, { password, ...rest }: NewPerson) {
    const { id } = await this.users.save({
      ...rest,
      passwordHash: await hashPassword(password),
      role: 'MEMBER',
      tenantId,
    });
    return this.users.findOneByOrFail({ id });
  }

  // The tenant is in the token, signed. No service ever reads it from a URL, a header or a body,
  // where the caller could put any company's id.
  private signToken({ id, tenantId, role }: AuthUser) {
    const { privateKey, kid } = signingKeys();
    return new SignJWT({ tenantId, role })
      .setProtectedHeader({ alg: 'RS256', kid })
      .setSubject(String(id))
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  }
}
