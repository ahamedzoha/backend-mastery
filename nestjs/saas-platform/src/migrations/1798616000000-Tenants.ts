import type { MigrationInterface, QueryRunner } from 'typeorm';

// Written by hand. The generated version adds required columns in one go, which fails on a table
// that has rows, and TypeORM knows nothing about roles or row-level security.
export class Tenants1798616000000 implements MigrationInterface {
  name = 'Tenants1798616000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Tenants, and which one each user belongs to. A required column can't be added to a table
    // that has rows. So: add it empty, fill it, require it.
    await queryRunner.query(`
      CREATE TYPE "auth"."users_role_enum" AS ENUM ('OWNER', 'MEMBER');
      CREATE TABLE "auth"."tenants" (
        "id" SERIAL NOT NULL,
        "name" character varying NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_53be67a04681c66b87ee27c9321" PRIMARY KEY ("id")
      );
      ALTER TABLE "auth"."users" ADD "tenantId" integer, ADD "role" "auth"."users_role_enum";
      ALTER TABLE "products"."products" ADD "tenantId" integer;
    `);

    // Everyone who signed up before tenants existed becomes the owner of their own one. It gets
    // the user's id, which makes the updates simple; the sequence then continues after the highest.
    await queryRunner.query(`
      INSERT INTO "auth"."tenants" ("id", "name") SELECT "id", "name" FROM "auth"."users";
      SELECT setval(pg_get_serial_sequence('"auth"."tenants"', 'id'), COALESCE(MAX("id"), 1), MAX("id") IS NOT NULL)
        FROM "auth"."tenants";
      UPDATE "auth"."users" SET "tenantId" = "id", "role" = 'OWNER';
      UPDATE "products"."products" SET "tenantId" = "createdBy";
    `);

    // TypeORM's own names for the indexes and the key, so it sees no difference later.
    await queryRunner.query(`
      ALTER TABLE "auth"."users" ALTER COLUMN "tenantId" SET NOT NULL, ALTER COLUMN "role" SET NOT NULL;
      ALTER TABLE "products"."products" ALTER COLUMN "tenantId" SET NOT NULL;
      CREATE INDEX "IDX_c58f7e88c286e5e3478960a998" ON "auth"."users" ("tenantId");
      CREATE INDEX "IDX_6804855ba1a19523ea57e0769b" ON "products"."products" ("tenantId");
      ALTER TABLE "auth"."users" ADD CONSTRAINT "FK_c58f7e88c286e5e3478960a998b"
        FOREIGN KEY ("tenantId") REFERENCES "auth"."tenants"("id");
    `);

    // 2. A Postgres role per service, which can only use that service's schema. The services
    // switch to it when they connect (shared/db.ts). It can't log in, so it needs no password.
    // This matters for part 3 too: Postgres skips row-level security for superusers and for a
    // table's owner. Roles belong to the whole server, so the Express app may have made them.
    for (const service of ['auth', 'products']) {
      const role = `saas_${service}`;
      await queryRunner.query(`
        DO $$ BEGIN CREATE ROLE ${role} NOLOGIN;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
        GRANT USAGE ON SCHEMA "${service}" TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${service}" TO ${role};
        GRANT USAGE ON ALL SEQUENCES IN SCHEMA "${service}" TO ${role};
        -- The same for tables that later migrations add.
        ALTER DEFAULT PRIVILEGES IN SCHEMA "${service}"
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role};
        ALTER DEFAULT PRIVILEGES IN SCHEMA "${service}" GRANT USAGE ON SEQUENCES TO ${role};
      `);
    }

    // 3. Row-level security: every query on this table only sees, and only writes, rows of the
    // tenant named in app.tenant_id. When that isn't set the comparison is NULL, so it sees no rows.
    await queryRunner.query(`
      ALTER TABLE "products"."products" ENABLE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON "products"."products"
        USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::int);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP POLICY tenant_isolation ON "products"."products";
      ALTER TABLE "products"."products" DISABLE ROW LEVEL SECURITY;
    `);
    // Takes back every grant in this database. The roles stay: other databases may use them.
    await queryRunner.query(`DROP OWNED BY saas_auth, saas_products`);
    await queryRunner.query(`
      ALTER TABLE "products"."products" DROP COLUMN "tenantId";
      ALTER TABLE "auth"."users" DROP COLUMN "tenantId", DROP COLUMN "role";
      DROP TABLE "auth"."tenants";
      DROP TYPE "auth"."users_role_enum";
    `);
  }
}
