import { type IncomingHttpHeaders, request } from 'node:http';
import { pipeline } from 'node:stream';
import type { Request, Response } from 'express';
import { AppException } from '../shared/app.exception.js';

// These describe one connection, not the message, so a proxy must not pass them on.
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'upgrade',
];

/**
 * Passes the request to another service and streams its answer back. The body goes through byte for
 * byte, never parsed: large uploads don't fill the gateway's memory, and signed bodies (Stripe's
 * webhooks, in step 4) still match their signature on the other side.
 *
 * Rejects if the service can't answer, so the exception filter sends the error.
 */
export function forward(
  service: string,
  url: string,
  req: Request,
  res: Response,
  timeoutMs = 10_000,
) {
  const target = new URL(url);
  const headers: IncomingHttpHeaders = { ...req.headers, host: target.host };
  for (const header of HOP_BY_HOP) delete headers[header];

  return new Promise<void>((resolve, reject) => {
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
        for (const [header, value] of Object.entries(reply.headers)) {
          // Node frames our own response, so the service's chunking doesn't apply to it.
          if (HOP_BY_HOP.includes(header) || header === 'transfer-encoding')
            continue;
          res.setHeader(header, value!);
        }
        // If the service dies halfway, this cuts the client's connection too: a broken download
        // must not look like a complete one.
        pipeline(reply, res, () => resolve());
      },
    );

    // Connected but silent: give up, or slow requests would pile up here.
    upstream.on('timeout', () => {
      upstream.destroy(
        new AppException(
          504,
          'SERVICE_TIMEOUT',
          `The ${service} service took too long`,
        ),
      );
    });
    upstream.on('error', (err) => {
      // Too late for an error response: it has started, or the client is gone.
      if (res.headersSent || res.destroyed) return resolve();
      reject(
        err instanceof AppException
          ? err
          : new AppException(
              503,
              'SERVICE_UNAVAILABLE',
              `The ${service} service is not available`,
            ),
      );
    });
    // The client went away: stop the work it asked for.
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
}
