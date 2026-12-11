import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Removes the sample prices the demo seed wrote on 2026-11-10 (owner's request, 2026-12-11:
 * Agrinvest quotes no prices for now, and nothing on the site may show an invented one).
 * - every grain buy price and diesel price: all were written by the demo seed, none was real;
 * - the invented EU series: the grain ones on the demo's own market names (the real EU rows,
 *   fetched since 2026-11-24, use the portal's long names) and every EU fertiliser row (the
 *   fertiliser feed had never answered; the job fills the table again if it does).
 * Locales, relations and lock rows go with them (ON DELETE CASCADE). Runs once.
 */
export async function up({ db, payload }: MigrateUpArgs): Promise<void> {
  const buy = await db.execute(sql`DELETE FROM "buy_prices" RETURNING "id";`)
  const diesel = await db.execute(sql`DELETE FROM "diesel_prices" RETURNING "id";`)
  const market = await db.execute(sql`
    DELETE FROM "market_prices"
    WHERE ("source" = 'eu-agrifood'
        AND "market" IN ('Constanta / FOB', 'Braila / Ex-works', 'Calarasi / Ex-works'))
      OR "source" = 'eu-fertiliser'
    RETURNING "id";`)
  payload.logger.info(
    `sample prices removed: ${buy.rows.length} buy, ${diesel.rows.length} diesel, ${market.rows.length} market`,
  )
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // Sample data is not restored.
}
