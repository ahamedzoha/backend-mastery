import './env.js';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ValidationException } from './common/validation.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { AppModule } from './app.module.js';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Behind a reverse proxy (Coolify's Traefik), every request comes from the proxy's IP, so the
  // login limiter would count all users as one. TRUST_PROXY=1 makes Express read the client IP from
  // the X-Forwarded-For header the proxy adds (one hop). Leave it unset without a proxy:
  // then anyone could send that header and pick their own IP.
  const proxyHops = Number(process.env.TRUST_PROXY ?? 0);
  if (proxyHops > 0) app.set('trust proxy', proxyHops);
  // Browsers hide most response headers from JavaScript; expose the one the 429 sets.
  app.enableCors({ exposedHeaders: ['Retry-After'] });

  // Validates every @Body({ schema }), @Query({ schema }) and @Param(..., { schema }).
  // The factory keeps Zod's issues, so the 400 body matches Express ({ code, details }).
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new ValidationException(issues),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = Number(process.env.PORT ?? 3102);
  await app.listen(port);
  console.log(`nest auth-system listening on http://localhost:${port}`);
}
await bootstrap();
