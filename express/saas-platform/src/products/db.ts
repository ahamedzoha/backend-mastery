import { createDb } from "../shared/db.js";

export const prisma = createDb("saas_products");

type TenantDb = Pick<typeof prisma, "product">;

/**
 * Runs queries as one tenant. Postgres hides every other tenant's rows (the tenant_isolation
 * policy), even from a query that forgets its `where`. Used without this, `prisma` sees no rows.
 */
export function forTenant<T>(
  tenantId: number,
  work: (db: TenantDb) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    // `true` means until the end of this transaction. Connections are reused, so a setting that
    // stayed on one would leak into the next request, which may be another tenant's.
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${String(tenantId)}, true)`;
    return work(tx);
  });
}
