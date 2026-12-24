import './env.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

async function bootstrap() {
  // With @nestjs/platform-socket.io installed, gateways use its IoAdapter by default,
  // attached to this same HTTP server.
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  const port = Number(process.env.PORT ?? 3103);
  await app.listen(port);
  console.log(`nest realtime-chat listening on http://localhost:${port}`);
}
await bootstrap();
