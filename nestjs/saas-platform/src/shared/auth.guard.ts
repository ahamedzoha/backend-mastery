import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { errors, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { z } from 'zod';
import { AppException } from './app.exception.js';

export const roles = ['OWNER', 'MEMBER'] as const;
export type Role = (typeof roles)[number];
export type AuthUser = { id: number; tenantId: number; role: Role };
export type AuthRequest = Request & { user?: AuthUser };

/** Injection token for where AuthGuard finds the auth service's public key. Each service provides it. */
export const TOKEN_KEYS = Symbol('TOKEN_KEYS');

const tokenPayload = z.object({
  sub: z.coerce.number().int().positive(),
  tenantId: z.number().int().positive(),
  role: z.enum(roles),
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
 * 401 unless the request has a valid access token. Every service checks the token itself instead of
 * trusting a "user id" header from the gateway: anyone who reached a service directly could send that.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger('AuthGuard');

  constructor(@Inject(TOKEN_KEYS) private readonly keys: JWTVerifyGetKey) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.get('authorization');
    if (!header?.startsWith('Bearer ')) {
      throw new AppException(401, 'UNAUTHENTICATED', 'Missing bearer token');
    }
    try {
      const { payload } = await jwtVerify(
        header.slice('Bearer '.length),
        this.keys,
        { algorithms: ['RS256'] },
      );
      const { sub, tenantId, role } = tokenPayload.parse(payload);
      req.user = { id: sub, tenantId, role };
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
        'SERVICE_UNAVAILABLE',
        'The auth service is not available',
      );
    }
    return true;
  }
}

/** 403 unless the user owns their company's account. List it after AuthGuard. */
@Injectable()
export class OwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    if (req.user?.role !== 'OWNER') {
      throw new AppException(403, 'FORBIDDEN', 'Only the owner can do this');
    }
    return true;
  }
}
