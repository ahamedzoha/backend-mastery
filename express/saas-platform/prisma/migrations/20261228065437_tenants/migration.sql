-- 1. Tenants, and which one each user belongs to.
CREATE TYPE "auth"."Role" AS ENUM ('OWNER', 'MEMBER');

CREATE TABLE "auth"."Tenant" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- A required column can't be added to a table that has rows. So: add it empty, fill it, require it.
ALTER TABLE "auth"."User" ADD COLUMN "tenantId" INTEGER, ADD COLUMN "role" "auth"."Role";
ALTER TABLE "products"."Product" ADD COLUMN "tenantId" INTEGER;

-- Everyone who signed up before tenants existed becomes the owner of their own one. It gets the
-- user's id, which makes the updates below simple; the sequence then continues after the highest.
INSERT INTO "auth"."Tenant" ("id", "name") SELECT "id", "name" FROM "auth"."User";
SELECT setval(pg_get_serial_sequence('"auth"."Tenant"', 'id'), COALESCE(MAX("id"), 1), MAX("id") IS NOT NULL) FROM "auth"."Tenant";
UPDATE "auth"."User" SET "tenantId" = "id", "role" = 'OWNER';
UPDATE "products"."Product" SET "tenantId" = "createdBy";

ALTER TABLE "auth"."User" ALTER COLUMN "tenantId" SET NOT NULL, ALTER COLUMN "role" SET NOT NULL;
ALTER TABLE "products"."Product" ALTER COLUMN "tenantId" SET NOT NULL;

CREATE INDEX "User_tenantId_idx" ON "auth"."User"("tenantId");
CREATE INDEX "Product_tenantId_idx" ON "products"."Product"("tenantId");
ALTER TABLE "auth"."User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "auth"."Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. A Postgres role per service, which can only use that service's schema. The services switch to
-- it when they connect (src/shared/db.ts). It can't log in, so it needs no password. This matters
-- for part 3 too: Postgres skips row-level security for superusers and for a table's owner.
-- Roles belong to the whole server, not one database, so they may already exist.
DO $$ BEGIN CREATE ROLE saas_auth NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE saas_products NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;

GRANT USAGE ON SCHEMA "auth" TO saas_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "auth" TO saas_auth;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "auth" TO saas_auth;
GRANT USAGE ON SCHEMA "products" TO saas_products;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "products" TO saas_products;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "products" TO saas_products;
-- The same for tables that later migrations add.
ALTER DEFAULT PRIVILEGES IN SCHEMA "auth" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO saas_auth;
ALTER DEFAULT PRIVILEGES IN SCHEMA "auth" GRANT USAGE ON SEQUENCES TO saas_auth;
ALTER DEFAULT PRIVILEGES IN SCHEMA "products" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO saas_products;
ALTER DEFAULT PRIVILEGES IN SCHEMA "products" GRANT USAGE ON SEQUENCES TO saas_products;

-- 3. Row-level security: every query on this table only sees, and only writes, rows of the tenant
-- named in app.tenant_id. When that isn't set the comparison is NULL, so it sees no rows at all.
ALTER TABLE "products"."Product" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "products"."Product"
    USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::int);