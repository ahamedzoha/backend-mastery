import type { EmailTokenType } from "../generated/prisma/client.js";
import { prisma } from "./db.js";
import { AppError } from "./errors.js";
import { sendMail } from "./mailer.js";
import { hashToken, newToken } from "./secure-tokens.js";

const HOUR_MS = 60 * 60 * 1000;
const lifetimes: Record<EmailTokenType, number> = {
  VERIFY_EMAIL: 24 * HOUR_MS,
  // Short, because whoever holds this token can take over the account.
  RESET_PASSWORD: 1 * HOUR_MS,
};

// Where links in emails point. In production, the public URL of the API.
const publicUrl = () => process.env.PUBLIC_URL ?? "http://localhost:3002";

// The client itself, or `tx` inside a transaction (same idea as in refresh-tokens.ts).
type Db = Pick<typeof prisma, "emailToken">;

// Any fixed number: it keeps these advisory locks apart from other uses of the same user id.
const EMAIL_TOKEN_LOCK = 1;

async function createEmailToken(userId: number, type: EmailTokenType) {
  const token = newToken();
  // Only the newest link works: requesting a new email retires the older ones.
  await prisma.$transaction(async (tx) => {
    // One at a time per user, held until commit. The transaction alone isn't enough: two requests
    // at once can't see each other's uncommitted link, so neither would retire the other's.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EMAIL_TOKEN_LOCK}::int, ${userId}::int)`;
    await tx.emailToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.emailToken.create({
      data: {
        tokenHash: hashToken(token),
        type,
        userId,
        expiresAt: new Date(Date.now() + lifetimes[type]),
      },
    });
  });
  return token;
}

/** Marks the token used and returns its user id. 400 if it's unknown, used, expired or the wrong type. */
export async function consumeEmailToken(
  token: string,
  type: EmailTokenType,
  db: Db = prisma,
) {
  const row = await db.emailToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  // Conditional update again: two clicks at once can't both use the same link.
  const { count } = row
    ? await db.emailToken.updateMany({
        where: {
          id: row.id,
          type,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      })
    : { count: 0 };
  if (!row || count === 0) {
    throw new AppError(
      400,
      "INVALID_EMAIL_TOKEN",
      "This link is invalid, expired or already used",
    );
  }
  return row.userId;
}

type Recipient = { id: number; email: string; name: string };

export async function sendVerificationEmail(user: Recipient) {
  const token = await createEmailToken(user.id, "VERIFY_EMAIL");
  await sendMail(
    user.email,
    "Verify your email address",
    `Hi ${user.name},\n\nConfirm your email address by opening this link (valid for 24 hours):\n\n` +
      `${publicUrl()}/auth/verify-email?token=${token}\n`,
  );
}

export async function sendPasswordResetEmail(user: Recipient) {
  const token = await createEmailToken(user.id, "RESET_PASSWORD");
  // No frontend in this project, so the email carries the token for POST /auth/reset-password.
  // A real app would link to its own "choose a new password" page with the token in the URL.
  await sendMail(
    user.email,
    "Reset your password",
    `Hi ${user.name},\n\nSomeone asked to reset your password. If it was you, send this token ` +
      `to POST /auth/reset-password within 1 hour:\n\ntoken=${token}\n\n` +
      `If it wasn't you, ignore this email: your password stays the same.\n`,
  );
}
