import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes, URL-safe: for refresh tokens (and the email links in N3). */
export const newToken = () => randomBytes(32).toString('base64url');

// The token is random, so a fast hash is enough: there's nothing to brute-force.
// (Passwords are guessable, which is why they need slow argon2 instead.)
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
