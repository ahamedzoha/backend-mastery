import { type IncomingHttpHeaders, request } from "node:http";
import { pipeline } from "node:stream";
import type { RequestHandler } from "express";
import { AppError } from "../shared/errors.js";

// These describe one connection, not the message, so a proxy must not pass them on.
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "upgrade",
];

/**
 * Passes the request to another service and streams its answer back. The body goes through byte for
 * byte, never parsed: large uploads don't fill the gateway's memory, and signed bodies (Stripe's
 * webhooks, in step 4) still match their signature on the other side.
 */
export function proxyTo(
  service: string,
  baseUrl: string,
  timeoutMs = 10_000,
): RequestHandler {
  const target = new URL(baseUrl);

  return (req, res, next) => {
    const headers: IncomingHttpHeaders = {
      ...req.headers,
      host: target.host,
    };
    for (const name of HOP_BY_HOP) delete headers[name];

    const upstream = request(
      {
        hostname: target.hostname,
        port: target.port,
        method: req.method,
        path: req.originalUrl,
        headers,
        timeout: timeoutMs,
      },
      (reply) => {
        res.status(reply.statusCode!);
        for (const [name, value] of Object.entries(reply.headers)) {
          // Node frames our own response, so the service's chunking doesn't apply to it.
          if (HOP_BY_HOP.includes(name) || name === "transfer-encoding")
            continue;
          res.setHeader(name, value!);
        }
        // If the service dies halfway, this cuts the client's connection too: a broken download
        // must not look like a complete one.
        pipeline(reply, res, () => {});
      },
    );

    // Connected but silent: give up, or slow requests would pile up here.
    upstream.on("timeout", () => {
      upstream.destroy(
        new AppError(
          504,
          "SERVICE_TIMEOUT",
          `The ${service} service took too long`,
        ),
      );
    });
    upstream.on("error", (err) => {
      if (res.headersSent || res.destroyed) return;
      next(
        err instanceof AppError
          ? err
          : new AppError(
              503,
              "SERVICE_UNAVAILABLE",
              `The ${service} service is not available`,
            ),
      );
    });
    // The client went away: stop the work it asked for.
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  };
}
