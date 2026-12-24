import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { corsOrigins } from './common/cors-origins.js';
import { ValidationException } from './common/validation.js';

/** Everything main.ts sets up besides listening. The e2e tests call it too, so they run the app as production does. */
export function configureApp(app: NestExpressApplication) {
  // Behind a reverse proxy (Coolify's Traefik), every request comes from the proxy's IP, so the
  // login limiter would count all users as one. TRUST_PROXY=1 makes Express read the client IP from
  // the X-Forwarded-For header the proxy adds (one hop). Leave it unset without a proxy:
  // then anyone could send that header and pick their own IP.
  const proxyHops = Number(process.env.TRUST_PROXY ?? 0);
  if (proxyHops > 0) app.set('trust proxy', proxyHops);
  // Browsers hide most response headers from JavaScript; expose the one the 429 sets.
  app.enableCors({
    origin: corsOrigins(),
    exposedHeaders: ['Retry-After'],
  });

  // Validates every @Body({ schema }), @Query({ schema }) and @Param(..., { schema }).
  // The factory keeps Zod's issues, so the 400 body matches Express ({ code, details }).
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new ValidationException(issues),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  return app;
}
