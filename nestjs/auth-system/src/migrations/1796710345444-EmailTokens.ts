import { MigrationInterface, QueryRunner } from "typeorm";

export class EmailTokens1796710345444 implements MigrationInterface {
    name = 'EmailTokens1796710345444'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."email_tokens_type_enum" AS ENUM('VERIFY_EMAIL', 'RESET_PASSWORD')`);
        await queryRunner.query(`CREATE TABLE "email_tokens" ("id" SERIAL NOT NULL, "tokenHash" character varying NOT NULL, "type" "public"."email_tokens_type_enum" NOT NULL, "userId" integer NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "usedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_3c9d0517a29ae032a37e258d517" UNIQUE ("tokenHash"), CONSTRAINT "PK_08abb3fa348e894c274a6730d35" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_aa5917bcee5cc8579c2f390892" ON "email_tokens"  ("userId", "type") `);
        await queryRunner.query(`ALTER TABLE "email_tokens" ADD CONSTRAINT "FK_0a5e6c81093655b770eabd04600" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "email_tokens" DROP CONSTRAINT "FK_0a5e6c81093655b770eabd04600"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aa5917bcee5cc8579c2f390892"`);
        await queryRunner.query(`DROP TABLE "email_tokens"`);
        await queryRunner.query(`DROP TYPE "public"."email_tokens_type_enum"`);
    }

}
