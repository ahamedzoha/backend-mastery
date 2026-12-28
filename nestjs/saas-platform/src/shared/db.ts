import './env.js';
import type { DataSourceOptions } from 'typeorm';

/** The database connection. Each service adds only its own entities, so it can't query another's. */
export const dbOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL,
  // Never let TypeORM change tables by itself: every change goes through a migration.
  synchronize: false,
} satisfies DataSourceOptions;
