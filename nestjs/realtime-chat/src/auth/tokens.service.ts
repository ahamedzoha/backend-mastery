import { Injectable, Logger } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';

export const roles = ['CUSTOMER', 'ADMIN'] as const;
export type Role = (typeof roles)[number];
export type AuthUser = { id: number; role: Role };

const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(roles),
  exp: z.number(),
});

// What makes a token bad, as opposed to not being able to fetch the key to check it with.
const badToken = [
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWTInvalid,
  errors.JWTExpired,
  errors.JWTClaimValidationFailed,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
  errors.JWKSNoMatchingKey,
  z.ZodError,
];

/**
 * The week 2 auth service signs access tokens with a private key only it has. This app verifies
 * them with the public key it publishes, so it holds no secret and can't mint tokens itself.
 */
@Injectable()
export class TokensService {
  private readonly logger = new Logger('Tokens');
  // Fetched on first use, cached, and fetched again when a token names a key it doesn't know.
  private readonly authServiceKeys = createRemoteJWKSet(
    new URL(
      `${process.env.AUTH_URL ?? 'http://localhost:3102'}/.well-known/jwks.json`,
    ),
  );

  /** The user behind a valid access token, plus when it expires (seconds since the epoch). */
  async verify(token: string): Promise<AuthUser & { exp: number }> {
    try {
      const { payload } = await jwtVerify(token, this.authServiceKeys, {
        algorithms: ['RS256'],
      });
      const { sub, role, exp } = tokenPayload.parse(payload);
      return { id: sub, role, exp };
    } catch (err) {
      if (badToken.some((type) => err instanceof type)) {
        throw new AppException(
          401,
          'INVALID_TOKEN',
          'Token is invalid or expired',
        );
      }
      this.logger.error("Could not fetch the auth service's public key", err);
      throw new AppException(
        503,
        'AUTH_UNAVAILABLE',
        'The auth service is not reachable',
      );
    }
  }
}
