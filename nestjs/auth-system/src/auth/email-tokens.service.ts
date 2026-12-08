import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { MailService } from '../mail/mail.service.js';
import { EmailToken, EmailTokenType } from './email-token.entity.js';
import { hashToken, newToken } from './secure-tokens.js';

const HOUR_MS = 60 * 60 * 1000;
const lifetimes: Record<EmailTokenType, number> = {
  [EmailTokenType.VERIFY_EMAIL]: 24 * HOUR_MS,
  // Short, because whoever holds this token can take over the account.
  [EmailTokenType.RESET_PASSWORD]: 1 * HOUR_MS,
};

// Where links in emails point. In production, the public URL of the API.
const publicUrl = () => process.env.PUBLIC_URL ?? 'http://localhost:3102';

type Recipient = { id: number; email: string; name: string };

@Injectable()
export class EmailTokensService {
  constructor(
    @InjectRepository(EmailToken)
    private readonly tokens: Repository<EmailToken>,
    private readonly mail: MailService,
  ) {}

  /** Marks the token used and returns its user id. 400 if it's unknown, used, expired or the wrong type. */
  async consume(
    token: string,
    type: EmailTokenType,
    manager: EntityManager = this.tokens.manager,
  ) {
    const row = await manager.findOneBy(EmailToken, {
      tokenHash: hashToken(token),
    });
    // Conditional update again: two clicks at once can't both use the same link.
    const { affected } = row
      ? await manager.update(
          EmailToken,
          {
            id: row.id,
            type,
            usedAt: IsNull(),
            expiresAt: MoreThan(new Date()),
          },
          { usedAt: new Date() },
        )
      : { affected: 0 };
    if (!row || !affected) {
      throw new AppException(
        400,
        'INVALID_EMAIL_TOKEN',
        'This link is invalid, expired or already used',
      );
    }
    return row.userId;
  }

  async sendVerificationEmail(user: Recipient) {
    const token = await this.create(user.id, EmailTokenType.VERIFY_EMAIL);
    await this.mail.send(
      user.email,
      'Verify your email address',
      `Hi ${user.name},\n\nConfirm your email address by opening this link (valid for 24 hours):\n\n` +
        `${publicUrl()}/auth/verify-email?token=${token}\n`,
    );
  }

  async sendPasswordResetEmail(user: Recipient) {
    const token = await this.create(user.id, EmailTokenType.RESET_PASSWORD);
    // No frontend in this project, so the email carries the token for POST /auth/reset-password.
    // A real app would link to its own "choose a new password" page with the token in the URL.
    await this.mail.send(
      user.email,
      'Reset your password',
      `Hi ${user.name},\n\nSomeone asked to reset your password. If it was you, send this token ` +
        `to POST /auth/reset-password within 1 hour:\n\ntoken=${token}\n\n` +
        `If it wasn't you, ignore this email: your password stays the same.\n`,
    );
  }

  private async create(userId: number, type: EmailTokenType) {
    // Only the newest link works: requesting a new email retires the older ones.
    await this.tokens.update(
      { userId, type, usedAt: IsNull() },
      { usedAt: new Date() },
    );
    const token = newToken();
    await this.tokens.insert({
      tokenHash: hashToken(token),
      type,
      userId,
      expiresAt: new Date(Date.now() + lifetimes[type]),
    });
    return token;
  }
}
