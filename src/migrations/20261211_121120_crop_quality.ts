import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "crops_quality_parameters" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "crops_quality_parameters_locales" (
  	"name" varchar,
  	"base" varchar,
  	"limit" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" varchar NOT NULL
  );
  
  CREATE TABLE "_crops_v_version_quality_parameters" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_crops_v_version_quality_parameters_locales" (
  	"name" varchar,
  	"base" varchar,
  	"limit" varchar,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_locale" "_locales" NOT NULL,
  	"_parent_id" integer NOT NULL
  );
  
  ALTER TABLE "crops_quality_parameters" ADD CONSTRAINT "crops_quality_parameters_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."crops"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "crops_quality_parameters_locales" ADD CONSTRAINT "crops_quality_parameters_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."crops_quality_parameters"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_crops_v_version_quality_parameters" ADD CONSTRAINT "_crops_v_version_quality_parameters_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_crops_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_crops_v_version_quality_parameters_locales" ADD CONSTRAINT "_crops_v_version_quality_parameters_locales_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_crops_v_version_quality_parameters"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "crops_quality_parameters_order_idx" ON "crops_quality_parameters" USING btree ("_order");
  CREATE INDEX "crops_quality_parameters_parent_id_idx" ON "crops_quality_parameters" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "crops_quality_parameters_locales_locale_parent_id_unique" ON "crops_quality_parameters_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "crops_quality_parameters_locales_parent_id_idx" ON "crops_quality_parameters_locales" USING btree ("_parent_id");
  CREATE INDEX "_crops_v_version_quality_parameters_order_idx" ON "_crops_v_version_quality_parameters" USING btree ("_order");
  CREATE INDEX "_crops_v_version_quality_parameters_parent_id_idx" ON "_crops_v_version_quality_parameters" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "_crops_v_version_quality_parameters_locales_locale_parent_id" ON "_crops_v_version_quality_parameters_locales" USING btree ("_locale","_parent_id");
  CREATE INDEX "_crops_v_version_quality_parameters_locales_parent_id_idx" ON "_crops_v_version_quality_parameters_locales" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "crops_quality_parameters" CASCADE;
  DROP TABLE "crops_quality_parameters_locales" CASCADE;
  DROP TABLE "_crops_v_version_quality_parameters" CASCADE;
  DROP TABLE "_crops_v_version_quality_parameters_locales" CASCADE;`)
}
