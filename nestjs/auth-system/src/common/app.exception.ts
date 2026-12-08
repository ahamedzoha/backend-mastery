import { HttpException } from '@nestjs/common';

/** Throw this from anywhere to send a specific status and error code (Express's AppError). */
export class AppException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string = code,
    // Extra response headers, e.g. Retry-After on a 429. The exception filter sets them.
    readonly headers: Record<string, string> = {},
  ) {
    super(message, status);
  }
}
