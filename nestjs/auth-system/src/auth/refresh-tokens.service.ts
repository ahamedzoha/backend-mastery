import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  type EntityManager,
  IsNull,
  MoreThan,
  Repository,
} from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { RefreshToken } from './refresh-token.entity.js';
import { hashToken, newToken } from './secure-tokens.js';

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const invalid = () =>
  new AppException(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');

@Injectable()
export class RefreshTokensService {
  private readonly logger = new Logger('RefreshTokens');

  constructor(
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Issues a new refresh token. No familyId means a new login, so a new family.
   * Pass a transaction's manager to issue it inside that transaction.
   */
  async issue(
    userId: number,
    familyId: string = randomUUID(),
    manager: EntityManager = this.tokens.manager,
  ) {
    const token = newToken();
    await manager.insert(RefreshToken, {
      tokenHash: hashToken(token),
      familyId,
      userId,
      expiresAt: new Date(Date.now() + LIFETIME_MS),
    });
    return token;
  }

  /**
   * Trades a refresh token for a new one in the same family. Each token works once.
   * Presenting a token that was already used means two parties hold it (one of them stole it),
   * so the whole family is revoked and both have to log in again.
   */
  async rotate(token: string) {
    const result = await this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(RefreshToken, {
        where: { tokenHash: hashToken(token) },
        relations: { user: true },
      });
      if (!existing) return { kind: 'unknown' as const };

      // Conditional update, like checkout's stock check: if two requests race with the same token,
      // only one of them sees revokedAt = null, so only one gets a new token.
      const { affected } = await manager.update(
        RefreshToken,
        {
          id: existing.id,
          revokedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
        { revokedAt: new Date() },
      );
      if (!affected) {
        const expired = !existing.revokedAt && existing.expiresAt <= new Date();
        return {
          kind: expired ? ('expired' as const) : ('reused' as const),
          existing,
        };
      }

      const refreshToken = await this.issue(
        existing.userId,
        existing.familyId,
        manager,
      );
      return { kind: 'ok' as const, user: existing.user, refreshToken };
    });

    if (result.kind === 'ok') return result;

    // Outside the transaction on purpose: throwing inside it would roll this revoke back.
    if (result.kind === 'reused') {
      const { userId, familyId } = result.existing;
      const affected = await this.revokeFamily(familyId);
      // Live tokens left in the family means someone else is still using this session:
      // a likely theft. A token from a session that was already logged out revokes nothing.
      if (affected > 0) {
        this.logger.warn(
          `Refresh token reused: user ${userId}, family ${familyId} revoked`,
        );
      }
    }
    // One answer for unknown, expired and reused, so a caller learns nothing about which it was.
    throw invalid();
  }

  /** Logout: ends the session (family) this token belongs to. Unknown tokens are ignored. */
  async revokeSession(token: string) {
    const existing = await this.tokens.findOne({
      where: { tokenHash: hashToken(token) },
      select: { familyId: true },
    });
    if (existing) await this.revokeFamily(existing.familyId);
  }

  /** Logout everywhere: ends every session the user has. */
  async revokeAll(userId: number) {
    await this.tokens.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  private async revokeFamily(familyId: string) {
    const { affected } = await this.tokens.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    return affected ?? 0;
  }
}
