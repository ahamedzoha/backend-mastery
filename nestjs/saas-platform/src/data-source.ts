import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ownerDbOptions } from './shared/db.js';

// Only for the typeorm CLI. It knows every service's entities, because one set of migrations covers
// the whole database. It runs from dist/ after `nest build`, so the globs match .js files.
export default new DataSource({
  ...ownerDbOptions,
  entities: [join(import.meta.dirname, '**/*.entity.js')],
  migrations: [join(import.meta.dirname, 'migrations/*.js')],
});
