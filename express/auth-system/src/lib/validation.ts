import { z } from "zod";

/**
 * `:id` route params arrive as strings; coerce to a positive integer or fail with 400.
 * The max is Postgres INT's limit: a bigger number would reach the database and fail there with a 500.
 */
export const idParams = z.object({
  id: z.coerce.number().int().positive().max(2_147_483_647),
});
