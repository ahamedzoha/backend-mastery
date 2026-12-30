import { Injectable } from '@nestjs/common';
import { DataSource, type Repository } from 'typeorm';
import { Product } from './product.entity.js';

@Injectable()
export class TenantDb {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Runs queries as one tenant. Postgres hides every other tenant's rows (the tenant_isolation
   * policy), even from a query that forgets its `where`. A repository used without this sees no rows.
   */
  forTenant<T>(
    tenantId: number,
    work: (products: Repository<Product>) => Promise<T>,
  ) {
    return this.dataSource.transaction(async (tx) => {
      // `true` means until the end of this transaction. Connections are reused, so a setting that
      // stayed on one would leak into the next request, which may be another tenant's.
      await tx.query(`SELECT set_config('app.tenant_id', $1, true)`, [
        String(tenantId),
      ]);
      return work(tx.getRepository(Product));
    });
  }
}
