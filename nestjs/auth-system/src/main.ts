import './env.js';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ValidationException } from './common/validation.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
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
