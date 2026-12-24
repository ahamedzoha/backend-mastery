import pg from 'pg';
import { DataSource } from 'typeorm';

// Runs once before the e2e tests: drops the test database, recreates it, and applies the
// migrations, so every run starts from the real schema with no leftover data.
export default async function setup() {
  const url = new URL(process.env.DATABASE_URL!);
  const name = url.pathname.slice(1);
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';

  const client = new pg.Client({ connectionString: maintenance.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${name}"`);
  await client.end();

  // The migration classes from src/migrations, loaded through Vite (the TypeORM CLI only reads
  // compiled .js files).
  const modules = import.meta.glob<Record<string, new () => unknown>>(
    '../src/migrations/*.ts',
    { eager: true },
  );
  const migrations = Object.values(modules).flatMap((m) => Object.values(m));
  const dataSource = new DataSource({
    type: 'postgres',
    url: url.toString(),
    migrations: migrations as never,
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
  await dataSource.destroy();
}
