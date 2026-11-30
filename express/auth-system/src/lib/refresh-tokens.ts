import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "./db.js";
import { AppError } from "./errors.js";

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

// The token is 32 random bytes, so a fast hash is enough: there's nothing to brute-force.
// (Passwords are guessable, which is why they need slow argon2 instead.)
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const invalid = () =>
  new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid");

// Anything with a refreshToken delegate: the client itself, or `tx` inside a transaction.
// (Prisma.TransactionClient doesn't fit, because our client is configured with `omit`.)
type Db = Pick<typeof prisma, "refreshToken">;

/** Issues a new refresh token. No familyId means a new login, so a new family. */
export async function issueRefreshToken(
  userId: number,
  familyId: string = randomUUID(),
  db: Db = prisma,
) {
  const token = randomBytes(32).toString("base64url");
  await db.refreshToken.create({
    data: {
      tokenHash: hash(token),
      familyId,
      userId,
      expiresAt: new Date(Date.now() + LIFETIME_MS),
    },
  });
  return token;
}

/**
 * Trades a refresh token for a new one in the same family. Each token works once.
 * Presenting a token that was already used means two parties hold it (one of them stole it),
 * so the whole family is revoked and both have to log in again.
 */
export async function rotateRefreshToken(token: string) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.refreshToken.findUnique({
      where: { tokenHash: hash(token) },
      include: { user: { select: { id: true, role: true } } },
    });
    if (!existing) return { kind: "unknown" as const };

    // Conditional update, like checkout's stock check: if two requests race with the same token,
    // only one of them sees revokedAt = null, so only one gets a new token.
    const { count } = await tx.refreshToken.updateMany({
      where: {
        id: existing.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      const expired = !existing.revokedAt && existing.expiresAt <= new Date();
      return {
        kind: expired ? ("expired" as const) : ("reused" as const),
        existing,
      };
    }

    const refreshToken = await issueRefreshToken(
      existing.userId,
      existing.familyId,
      tx,
    );
    return { kind: "ok" as const, user: existing.user, refreshToken };
  });

  if (result.kind === "ok") return result;

  // Outside the transaction on purpose: throwing inside it would roll this revoke back.
  if (result.kind === "reused") {
    const { userId, familyId } = result.existing;
    const { count } = await revokeFamily(familyId);
    // Live tokens left in the family means someone else is still using this session:
    // a likely theft. A token from a session that was already logged out revokes nothing.
    if (count > 0) {
      console.warn(
        `Refresh token reused: user ${userId}, family ${familyId} revoked`,
      );
    }
  }
  // One answer for unknown, expired and reused, so a caller learns nothing about which it was.
  throw invalid();
}

function revokeFamily(familyId: string) {
  return prisma.refreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Logout: ends the session (family) this token belongs to. Unknown tokens are ignored. */
export async function revokeSession(token: string) {
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: hash(token) },
    select: { familyId: true },
  });
  if (existing) await revokeFamily(existing.familyId);
}

/** Logout everywhere: ends every session the user has. */
export function revokeAllSessions(userId: number) {
  return prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
