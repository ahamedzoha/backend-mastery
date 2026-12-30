import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createRemoteJWKSet } from 'jose';
import { TOKEN_KEYS } from '../shared/auth.guard.js';
import { serviceDbOptions } from '../shared/db.js';
import { Product } from './product.entity.js';
import { ProductsController } from './products.controller.js';
import { TenantDb } from './tenant-db.js';

@Module({})
export class ProductsModule {
  /** A dynamic module: it takes the auth service's address, so tests can pass their own. */
  static register(authUrl: string): DynamicModule {
    return {
      module: ProductsModule,
      imports: [
        TypeOrmModule.forRoot({
          ...serviceDbOptions('saas_products'),
          entities: [Product],
        }),
      ],
      controllers: [ProductsController],
      providers: [
        TenantDb,
        // Fetched from the auth service on first use, then cached. So tokens keep working here for
        // a while even if the auth service is down.
        {
          provide: TOKEN_KEYS,
          useFactory: () =>
            createRemoteJWKSet(new URL('/.well-known/jwks.json', authUrl)),
        },
      ],
    };
  }
}
