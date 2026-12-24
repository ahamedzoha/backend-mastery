import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The e2e tests need Postgres, but they never touch your dev database: they use the database
// named in DATABASE_URL plus "_test", which test/global-setup.ts recreates on every run.
// Set here, in the main process, so the global setup and every test worker see it.
if (existsSync('.env')) process.loadEnvFile('.env');
const url = new URL(
  process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/nest_auth',
);
if (!url.pathname.endsWith('_test')) url.pathname += '_test';
process.env.DATABASE_URL = url.toString();
// Set here, whatever .env says, so tests don't depend on your local settings.
process.env.JWT_PRIVATE_KEY = Buffer.from(
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }).privateKey,
).toString('base64');
process.env.CORS_ORIGINS = 'https://allowed.example';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
