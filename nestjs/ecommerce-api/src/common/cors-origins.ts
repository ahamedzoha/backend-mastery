/**
 * Other sites whose pages may call this API, from CORS_ORIGINS (comma-separated). Empty means none:
 * pages served by this app itself, and clients that aren't browsers, need no entry.
 * new URL() makes a typo (or '*') fail at startup instead of silently never matching.
 */
export const corsOrigins = () =>
  (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => new URL(origin).origin);
