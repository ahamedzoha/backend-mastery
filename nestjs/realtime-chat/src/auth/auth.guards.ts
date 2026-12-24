import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../common/app.exception.js';
import { type AuthUser, TokensService } from './tokens.service.js';

export type AuthRequest = Request & { user?: AuthUser };

/** 401 unless the request has a valid `Authorization: Bearer <token>` header from the auth service. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokensService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.get('authorization');
    const token = header?.startsWith('Bearer ')
      ? header.slice('Bearer '.length)
      : undefined;
    if (!token) {
      throw new AppException(401, 'UNAUTHENTICATED', 'Missing bearer token');
    }
    const { id, role } = await this.tokens.verify(token);
    req.user = { id, role };
    return true;
  }
}

/** 403 unless the logged-in user is an admin. List it after AuthGuard. */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    if (req.user?.role !== 'ADMIN') {
      throw new AppException(403, 'FORBIDDEN', 'Admins only');
    }
    return true;
  }
}
