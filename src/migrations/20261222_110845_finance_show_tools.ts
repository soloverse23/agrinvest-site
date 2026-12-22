import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "finance_products" ADD COLUMN "show_tools" boolean DEFAULT true;
  ALTER TABLE "_finance_products_v" ADD COLUMN "version_show_tools" boolean DEFAULT true;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "finance_products" DROP COLUMN "show_tools";
  ALTER TABLE "_finance_products_v" DROP COLUMN "version_show_tools";`)
}
