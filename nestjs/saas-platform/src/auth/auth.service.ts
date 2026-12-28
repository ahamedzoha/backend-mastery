import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { SignJWT } from 'jose';
import { Repository } from 'typeorm';
import { AppException } from '../shared/app.exception.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { signingKeys } from './signing-keys.js';
import { User } from './user.entity.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async register(email: string, password: string, name: string) {
    const passwordHash = await hashPassword(password);
    const { id } = await this.users.save({ email, passwordHash, name });
    // Read it back: what save() returns still has the hash on it.
    return { accessToken: await this.signToken(id), user: await this.me(id) };
  }

  async login(email: string, password: string) {
    const user = await this.users
      .createQueryBuilder('user')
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
    return { accessToken: await this.signToken(user.id), user: safeUser };
  }

  async me(id: number) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new AppException(404, 'NOT_FOUND', 'User not found');
    return user;
  }

  private signToken(userId: number) {
    const { privateKey, kid } = signingKeys();
    return new SignJWT()
      .setProtectedHeader({ alg: 'RS256', kid })
      .setSubject(String(userId))
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  }
}
