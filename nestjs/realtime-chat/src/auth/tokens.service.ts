import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';

export const roles = ['CUSTOMER', 'ADMIN'] as const;
export type Role = (typeof roles)[number];
export type AuthUser = { id: number; role: Role };

// The access tokens come from the week 2 auth service. This app shares its JWT_SECRET,
// so it can verify them itself, with no call to the auth service per request.
const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(roles),
  exp: z.number(),
});

@Injectable()
export class TokensService {
  constructor(private readonly jwt: JwtService) {}

  /** The user behind a valid access token, plus when it expires (seconds since the epoch). */
  verify(token: string): AuthUser & { exp: number } {
    try {
      const payload = tokenPayload.parse(this.jwt.verify(token));
      return { id: payload.sub, role: payload.role, exp: payload.exp };
    } catch {
      throw new AppException(
        401,
        'INVALID_TOKEN',
        'Token is invalid or expired',
      );
    }
  }
}
