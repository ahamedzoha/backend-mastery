import '../shared/env.js';
import { start } from '../shared/service.js';
import { GatewayModule } from './gateway.module.js';

await start(
  'gateway',
  Number(process.env.GATEWAY_PORT ?? 3104),
  GatewayModule.register({
    auth: process.env.AUTH_URL ?? 'http://localhost:3141',
    products: process.env.PRODUCTS_URL ?? 'http://localhost:3142',
  }),
  { isGateway: true },
);
