import { randomUUID } from 'node:crypto';
import { Logger, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { RequestHandler } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { ValidationException } from './validation.js';

type RootModule = Parameters<typeof NestFactory.create>[0];

/**
 * One line per request, with an id that follows it through every service. The gateway makes the id
 * and passes it on, so searching the logs for it shows everything one request did.
 */
function logRequests(service: string, startsHere: boolean): RequestHandler {
  const logger = new Logger(service);
  return (req, res, next) => {
    // The gateway ignores an id sent from outside: callers don't get to write our logs.
    const given = startsHere ? undefined : req.get('x-request-id');
    const id = given ?? randomUUID();
    req.headers['x-request-id'] = id;
    res.set('x-request-id', id);

    const start = performance.now();
    res.on('finish', () => {
      const ms = Math.round(performance.now() - start);
      logger.log(
        `${id.slice(0, 8)} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms}ms`,
      );
    });
    next();
  };
}

/** What every service has in common. The module adds the rest. The e2e tests call it too. */
export async function createService(
  name: string,
  module: RootModule,
  { isGateway = false } = {},
) {
  const app = await NestFactory.create<NestExpressApplication>(module, {
    // The gateway passes bodies on unread: see gateway/proxy.ts.
    bodyParser: !isGateway,
  });
  app.use(helmet());
  app.use(logRequests(name, isGateway));

  // Only says "this process is up". If it also checked the other services, one of them being down
  // would make the platform restart the healthy ones.
  const http = app.getHttpAdapter();
  http.get('/health', (_req, res) => {
    http.reply(res, { status: 'ok', service: name }, 200);
  });

  // Validates every @Body({ schema }), and keeps Zod's issues for the 400 body.
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new ValidationException(issues),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  return app;
}

export async function start(
  name: string,
  port: number,
  ...service: [module: RootModule, options?: { isGateway?: boolean }]
) {
  const app = await createService(name, ...service);
  await app.listen(port);
  new Logger(name).log(`listening on http://localhost:${port}`);
}
