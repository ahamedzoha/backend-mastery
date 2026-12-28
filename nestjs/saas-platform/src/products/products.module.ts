import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createRemoteJWKSet } from 'jose';
import { TOKEN_KEYS } from '../shared/auth.guard.js';
import { dbOptions } from '../shared/db.js';
import { Product } from './product.entity.js';
import { ProductsController } from './products.controller.js';

@Module({})
export class ProductsModule {
  /** A dynamic module: it takes the auth service's address, so tests can pass their own. */
  static register(authUrl: string): DynamicModule {
    return {
      module: ProductsModule,
      imports: [
        TypeOrmModule.forRoot({ ...dbOptions, entities: [Product] }),
        TypeOrmModule.forFeature([Product]),
      ],
      controllers: [ProductsController],
      providers: [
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
