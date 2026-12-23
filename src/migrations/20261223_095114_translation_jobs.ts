import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_translation_jobs_source" AS ENUM('ro', 'en');
  CREATE TYPE "public"."enum_translation_jobs_status" AS ENUM('open', 'published', 'failed');
  CREATE TABLE "translation_jobs" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"ref" varchar NOT NULL,
  	"collection_slug" varchar NOT NULL,
  	"doc_id" numeric NOT NULL,
  	"source" "enum_translation_jobs_source" NOT NULL,
  	"status" "enum_translation_jobs_status" DEFAULT 'open' NOT NULL,
  	"entries" jsonb,
  	"attempts" numeric DEFAULT 0,
  	"reason" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE UNIQUE INDEX "translation_jobs_ref_idx" ON "translation_jobs" USING btree ("ref");
  CREATE INDEX "translation_jobs_collection_slug_idx" ON "translation_jobs" USING btree ("collection_slug");
  CREATE INDEX "translation_jobs_status_idx" ON "translation_jobs" USING btree ("status");
  CREATE INDEX "translation_jobs_updated_at_idx" ON "translation_jobs" USING btree ("updated_at");
  CREATE INDEX "translation_jobs_created_at_idx" ON "translation_jobs" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "translation_jobs" CASCADE;
  DROP TYPE "public"."enum_translation_jobs_source";
  DROP TYPE "public"."enum_translation_jobs_status";`)
}
