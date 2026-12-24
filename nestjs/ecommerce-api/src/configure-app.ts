import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { corsOrigins } from './common/cors-origins.js';
import { ValidationException } from './common/validation.js';

/** Everything main.ts sets up besides listening. The e2e tests call it too, so they run the app as production does. */
export function configureApp(app: INestApplication) {
  app.enableCors({ origin: corsOrigins() });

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
