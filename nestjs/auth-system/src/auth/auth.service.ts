import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { User } from '../users/user.entity.js';
import { EmailTokenType } from './email-token.entity.js';
import { EmailTokensService } from './email-tokens.service.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { RefreshToken } from './refresh-token.entity.js';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { EmailLimiter } from './email-limiter.js';
import { LoginLimiter } from './login-limiter.js';

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly refreshTokens: RefreshTokensService,
    private readonly emailTokens: EmailTokensService,
    private readonly dataSource: DataSource,
    private readonly loginLimiter: LoginLimiter,
    private readonly emailLimiter: EmailLimiter,
  ) {}

  // A taken email hits the unique constraint: 23505, so 409.
  async register(email: string, password: string, name: string) {
    const passwordHash = await hashPassword(password);
    // save() hands back the object it saved, hash included, so strip it.
    const { passwordHash: _, ...user } = await this.users.save(
      this.users.create({ email, passwordHash, name }),
    );
    const refreshToken = await this.refreshTokens.issue(user.id);
    await this.emailTokens
      .sendVerificationEmail(user)
      .catch((err) => this.logMailError(err));
    return { accessToken: this.sign(user), refreshToken, user };
  }

  async login(email: string, password: string, ip: string) {
    this.loginLimiter.startAttempt(ip, email);

    // passwordHash has select: false, so ask for it explicitly.
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
    // Always run verify, even with no user, so both failures take the same time.
    const ok = await verifyPassword(user?.passwordHash, password);
    // Same answer for "no such user" and "wrong password", so the response doesn't reveal which emails exist.
    if (!user || !ok) {
      throw new AppException(
        401,
        'INVALID_CREDENTIALS',
        'Email or password is incorrect',
      );
    }
    this.loginLimiter.succeeded(ip, email);
    const { passwordHash: _, ...safeUser } = user;
    // Every login starts a new session (a new token family), so each device can log out on its own.
    const refreshToken = await this.refreshTokens.issue(user.id);
    return { accessToken: this.sign(user), refreshToken, user: safeUser };
  }

  async refresh(token: string) {
    const { user, refreshToken } = await this.refreshTokens.rotate(token);
    return { accessToken: this.sign(user), refreshToken };
  }

  // Using the token proves the user reads that inbox.
  async verifyEmail(token: string) {
    const userId = await this.emailTokens.consume(
      token,
      EmailTokenType.VERIFY_EMAIL,
    );
    await this.users.update(userId, { emailVerifiedAt: new Date() });
    return this.users.findOneByOrFail({ id: userId });
  }

  async resendVerification(userId: number, ip: string) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) throw new AppException(404, 'NOT_FOUND', 'User not found');
    if (user.emailVerifiedAt) {
      throw new AppException(
        409,
        'ALREADY_VERIFIED',
        'Email is already verified',
      );
    }
    this.emailLimiter.startRequest(ip, user.email);
    await this.emailTokens.sendVerificationEmail(user);
  }

  // Returns before the email is sent: waiting for SMTP would make "account exists" slower,
  // and the response must not reveal which emails have accounts.
  async forgotPassword(email: string, ip: string) {
    // Before the lookup, so a 429 doesn't depend on whether the account exists.
    this.emailLimiter.startRequest(ip, email);
    const user = await this.users.findOneBy({ email });
    if (user) {
      void this.emailTokens
        .sendPasswordResetEmail(user)
        .catch((err) => this.logMailError(err));
    }
  }

  async resetPassword(token: string, password: string) {
    // Hash first: argon2 is slow, and the transaction shouldn't hold its locks while it runs.
    const passwordHash = await hashPassword(password);

    await this.dataSource.transaction(async (manager) => {
      const userId = await this.emailTokens.consume(
        token,
        EmailTokenType.RESET_PASSWORD,
        manager,
      );
      await manager.update(User, { id: userId }, { passwordHash });
      // The reset link came through the inbox, so the address is proven too.
      await manager.update(
        User,
        { id: userId, emailVerifiedAt: IsNull() },
        { emailVerifiedAt: new Date() },
      );
      // Log out every session: if the password leaked, the attacker's refresh tokens die here.
      await manager.update(
        RefreshToken,
        { userId, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
    });
  }

  async me(id: number) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new AppException(404, 'NOT_FOUND', 'User not found');
    return user;
  }

  private sign(user: Pick<User, 'id' | 'role'>) {
    return this.jwt.sign({ sub: String(user.id), role: user.role });
  }

  // Sending can fail (SMTP down). The account still exists, and the user can ask for a new email.
  private logMailError(err: unknown) {
    this.logger.error('Could not send email', err);
  }
}
