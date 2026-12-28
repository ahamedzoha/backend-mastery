import '../shared/env.js';
import { start } from '../shared/service.js';
import { ProductsModule } from './products.module.js';

await start(
  'products',
  Number(process.env.PRODUCTS_PORT ?? 3142),
  ProductsModule.register(process.env.AUTH_URL ?? 'http://localhost:3141'),
);
