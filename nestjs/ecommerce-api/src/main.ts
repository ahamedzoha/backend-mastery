import './env.js';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';
import { ObserveInstrument } from './observe.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  configureApp(app);

  const port = Number(process.env.PORT ?? 3101);
  await app.listen(port);
  console.log(`nest ecommerce-api listening on http://localhost:${port}`);
}
await bootstrap();
