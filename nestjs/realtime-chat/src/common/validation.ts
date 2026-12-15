import { z } from 'zod';

/**
 * `:id`-style route params arrive as strings; coerce to a positive integer or fail with 400.
 * The max is Postgres INT's limit: a bigger number would reach the database and fail there with a 500.
 */
export const idParam = z.coerce.number().int().positive().max(2_147_483_647);

/** Thrown by the global validation pipe; the exception filter turns it into a 400. */
export class ValidationException extends Error {
  constructor(readonly issues: readonly unknown[]) {
    super('Validation failed');
  }
}
