import type { IncomingMessage } from "node:http";

/**
 * Other sites whose pages may call this API, from CORS_ORIGINS (comma-separated). Empty means none:
 * pages served by this app itself, and clients that aren't browsers, need no entry.
 * new URL() makes a typo (or "*") fail at startup instead of silently never matching.
 */
export const corsOrigins = () =>
  (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => new URL(origin).origin);

/**
 * Browsers don't apply CORS to WebSockets, so check the Origin header ourselves: this app's own
 * pages and CORS_ORIGINS only. Clients that aren't browsers send no Origin and may connect.
 */
export function isSocketOriginAllowed(req: IncomingMessage) {
  const { origin, host } = req.headers;
  if (!origin) return true;
  if (corsOrigins().includes(origin)) return true;
  return URL.canParse(origin) && new URL(origin).host === host;
}
