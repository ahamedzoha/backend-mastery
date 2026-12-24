import { join } from 'node:path';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { corsOrigins } from './common/cors-origins.js';
import { ValidationException } from './common/validation.js';

/** Everything main.ts sets up besides listening. The e2e tests call it too, so they run the app as production does. */
export function configureApp(app: NestExpressApplication) {
  // The demo page, the same files as the Express app serves.
  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  // Validates every @Body({ schema }), @Query({ schema }) and @Param(..., { schema }).
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new ValidationException(issues),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: corsOrigins() });
  return app;
}
