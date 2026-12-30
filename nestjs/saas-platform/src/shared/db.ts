import './env.js';
import type { DataSourceOptions } from 'typeorm';

/** The connection as the database's owner. Only for migrations: see data-source.ts. */
export const ownerDbOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL,
  // Never let TypeORM change tables by itself: every change goes through a migration.
  synchronize: false,
} satisfies DataSourceOptions;

/**
 * The connection for a service. It works as that service's Postgres role, so it can only touch that
 * service's tables and can't get around row-level security. The tenants migration creates the roles.
 */
export const serviceDbOptions = (role: 'saas_auth' | 'saas_products') =>
  ({
    ...ownerDbOptions,
    // Sent when connecting, so every connection in the pool starts out as this role.
    extra: { options: `-c role=${role}` },
  }) satisfies DataSourceOptions;
