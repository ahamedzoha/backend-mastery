import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// The e2e tests need Postgres, but they never touch your dev database: they use the database
// named in DATABASE_URL plus "_test", which test/e2e/global-setup.ts recreates on every run.
// Set here, in the main process, so the global setup and every test worker see it.
if (existsSync(".env")) process.loadEnvFile(".env");
const url = new URL(
  process.env.DATABASE_URL ??
    "postgresql://postgres:postgres@localhost:5432/express_auth",
);
if (!url.pathname.endsWith("_test")) url.pathname += "_test";
process.env.DATABASE_URL = url.toString();
// Set here, whatever .env says, so tests don't depend on your local settings.
process.env.JWT_PRIVATE_KEY = Buffer.from(
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).privateKey,
).toString("base64");
process.env.CORS_ORIGINS = "https://allowed.example";

export default defineConfig({
  test: {
    include: ["test/e2e/**/*.e2e.ts"],
    globalSetup: ["test/e2e/global-setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
