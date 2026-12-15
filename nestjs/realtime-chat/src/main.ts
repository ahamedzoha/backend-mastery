import './env.js';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { ValidationException } from './common/validation.js';

async function bootstrap() {
  // With @nestjs/platform-socket.io installed, gateways use its IoAdapter by default,
  // attached to this same HTTP server.
  const app = await NestFactory.create(AppModule);
  // Validates every @Body({ schema }), @Query({ schema }) and @Param(..., { schema }).
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new ValidationException(issues),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors();

  const port = Number(process.env.PORT ?? 3103);
  await app.listen(port);
  console.log(`nest realtime-chat listening on http://localhost:${port}`);
}
await bootstrap();
