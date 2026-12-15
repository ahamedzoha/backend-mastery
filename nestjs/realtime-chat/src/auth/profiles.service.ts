import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';

const profile = z.object({ id: z.number(), name: z.string() });

/**
 * The token only carries the user id and role, so the display name comes from the auth
 * service's GET /auth/me. Called once per socket connection, not per message.
 */
@Injectable()
export class ProfilesService {
  async fetch(token: string) {
    const authUrl = process.env.AUTH_URL ?? 'http://localhost:3102';
    let res: Response;
    try {
      res = await fetch(`${authUrl}/auth/me`, {
        headers: { authorization: `Bearer ${token}` },
        // Don't let a slow auth service hold the connection open forever.
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new AppException(
        503,
        'AUTH_UNAVAILABLE',
        'The auth service is not reachable',
      );
    }
    if (res.status === 401 || res.status === 404) {
      throw new AppException(
        401,
        'INVALID_TOKEN',
        'Token is invalid or expired',
      );
    }
    if (!res.ok) {
      throw new AppException(
        503,
        'AUTH_UNAVAILABLE',
        'The auth service returned an error',
      );
    }
    return profile.parse(await res.json());
  }
}
