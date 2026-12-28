import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { AppException } from './app.exception.js';
import { ValidationException } from './validation.js';

/** Every service answers errors as { error: { code, message } }, so clients can't tell them apart. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const send = (status: number, error: object) =>
      res.status(status).json({ error });

    if (exception instanceof ValidationException) {
      return send(400, { code: 'VALIDATION', details: exception.issues });
    }
    if (exception instanceof AppException) {
      res.set(exception.headers);
      return send(exception.getStatus(), {
        code: exception.code,
        message: exception.message,
      });
    }
    if (exception instanceof HttpException) {
      // Nest's own errors, e.g. the 404 for an unknown route.
      const status = exception.getStatus();
      return send(status, {
        code: HttpStatus[status] ?? 'ERROR',
        message: exception.message,
      });
    }
    // Postgres' unique constraint error. Checked by code, so the gateway needn't load TypeORM.
    if ((exception as { code?: string } | null)?.code === '23505') {
      return send(409, {
        code: 'ALREADY_EXISTS',
        message: 'A record with that value already exists',
      });
    }
    this.logger.error(exception);
    return send(500, { code: 'INTERNAL', message: 'Something went wrong' });
  }
}
