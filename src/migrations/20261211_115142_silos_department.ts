import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Client edits of 2026-12-11 (schema): a Silozuri department, a base's drying capacity and rail
 * siding, and the crops' harvest order for lists and pickers. A new enum value cannot be used in
 * the transaction that adds it, so the data follows in `20261211_121121_client_data`.
 */

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_pages_department" ADD VALUE 'silozuri' BEFORE 'comercial';
  ALTER TYPE "public"."enum__pages_v_version_department" ADD VALUE 'silozuri' BEFORE 'comercial';
  ALTER TYPE "public"."enum_users_roles" ADD VALUE 'silozuri' BEFORE 'comercial';
  ALTER TABLE "bases" ADD COLUMN "drying_capacity" numeric;
  ALTER TABLE "bases" ADD COLUMN "rail" boolean DEFAULT false;
  ALTER TABLE "_bases_v" ADD COLUMN "version_drying_capacity" numeric;
  ALTER TABLE "_bases_v" ADD COLUMN "version_rail" boolean DEFAULT false;
  ALTER TABLE "crops" ADD COLUMN "harvest_order" numeric;
  ALTER TABLE "_crops_v" ADD COLUMN "version_harvest_order" numeric;
  CREATE INDEX "crops_harvest_order_idx" ON "crops" USING btree ("harvest_order");
  CREATE INDEX "_crops_v_version_version_harvest_order_idx" ON "_crops_v" USING btree ("version_harvest_order");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   UPDATE "pages" SET "department" = 'cereale' WHERE "department" = 'silozuri';
  UPDATE "_pages_v" SET "version_department" = 'cereale' WHERE "version_department" = 'silozuri';
  DELETE FROM "users_roles" WHERE "value" = 'silozuri';
  ALTER TABLE "pages" ALTER COLUMN "department" SET DATA TYPE text;
  DROP TYPE "public"."enum_pages_department";
  CREATE TYPE "public"."enum_pages_department" AS ENUM('cereale', 'comercial', 'ifn', 'logistica', 'motorina', 'continut');
  ALTER TABLE "pages" ALTER COLUMN "department" SET DATA TYPE "public"."enum_pages_department" USING "department"::"public"."enum_pages_department";
  ALTER TABLE "_pages_v" ALTER COLUMN "version_department" SET DATA TYPE text;
  DROP TYPE "public"."enum__pages_v_version_department";
  CREATE TYPE "public"."enum__pages_v_version_department" AS ENUM('cereale', 'comercial', 'ifn', 'logistica', 'motorina', 'continut');
  ALTER TABLE "_pages_v" ALTER COLUMN "version_department" SET DATA TYPE "public"."enum__pages_v_version_department" USING "version_department"::"public"."enum__pages_v_version_department";
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_users_roles";
  CREATE TYPE "public"."enum_users_roles" AS ENUM('admin', 'cereale', 'comercial', 'ifn', 'logistica', 'motorina', 'continut');
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE "public"."enum_users_roles" USING "value"::"public"."enum_users_roles";
  DROP INDEX "crops_harvest_order_idx";
  DROP INDEX "_crops_v_version_version_harvest_order_idx";
  ALTER TABLE "bases" DROP COLUMN "drying_capacity";
  ALTER TABLE "bases" DROP COLUMN "rail";
  ALTER TABLE "_bases_v" DROP COLUMN "version_drying_capacity";
  ALTER TABLE "_bases_v" DROP COLUMN "version_rail";
  ALTER TABLE "crops" DROP COLUMN "harvest_order";
  ALTER TABLE "_crops_v" DROP COLUMN "version_harvest_order";`)
}
