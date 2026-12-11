import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

import { applyGrainQuality } from '@/lib/grain-quality'

/**
 * Client edits of 2026-12-11 (data), from the Head of Grain Trading:
 * - the Storage and Drying pages move to the new Silozuri department (they also own the bases);
 * - the five grain crops get their harvest order, the order of lists and pickers;
 * - the Valea Nucarilor base is no longer Agrinvest's, so the register counts 16 bases (S1);
 * - grain selling and storage requests go to Cristina Sipos, and the requests received so far
 *   (test and demo ones) are removed;
 * - the five crops get Agrinvest's quality parameters (`src/lib/grain-quality.ts`), replacing
 *   the demo reception limits.
 * Runs once, inside the migration's transaction.
 */

const harvest = ['barley', 'wheat', 'rapeseed', 'sunflower', 'maize']
const grainLeads = ['vanzare-cereale', 'depozitare'] as const
const contact = {
  name: 'Cristina Sipos',
  phone: '+40 786 335 647',
  email: 'sipos.cristina@agrinvest.ro',
}
const role = { ro: 'Coordonator Dep. Achiziții Cereale', en: 'Grain Purchasing Coordinator' }

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Storage and drying pages, found by their Romanian path.
  await db.execute(sql`
  WITH found AS (
    SELECT l."_parent_id" AS id FROM "pages_locales" l
    WHERE l."_locale" = 'ro' AND l."path" IN ('/depozitare', '/depozitare/uscare')
  ), pages_done AS (
    UPDATE "pages" p SET "department" = 'silozuri' FROM found f WHERE p."id" = f.id
  )
  UPDATE "_pages_v" v SET "version_department" = 'silozuri' FROM found f WHERE v."parent_id" = f.id;`)

  for (const [i, key] of harvest.entries())
    await db.execute(sql`
    WITH crop AS (UPDATE "crops" SET "harvest_order" = ${i + 1} WHERE "key" = ${key} RETURNING "id")
    UPDATE "_crops_v" SET "version_harvest_order" = ${i + 1}
    WHERE "parent_id" IN (SELECT "id" FROM crop);`)

  const { docs: gone } = await payload.delete({
    collection: 'bases',
    where: { name: { equals: 'Valea Nucarilor' } },
    req,
  })
  payload.logger.info(`silos data: ${gone.length} base(s) Valea Nucarilor removed`)
  // One base fewer in the register's count (S1), only while it still says 17.
  await db.execute(sql`
  WITH s1 AS (UPDATE "figures_rows" SET "number" = 16 WHERE "key" = 'S1' AND "number" = 17 RETURNING "id")
  UPDATE "figures_rows_locales" SET "value" = '16'
  WHERE "_parent_id" IN (SELECT "id" FROM s1) AND "value" = '17';`)

  const { docs: old } = await payload.delete({
    collection: 'leads',
    where: { type: { in: [...grainLeads] } },
    req,
  })
  payload.logger.info(`silos data: ${old.length} earlier grain request(s) removed`)

  const found = await payload.find({
    collection: 'people',
    where: { name: { equals: contact.name } },
    limit: 1,
    depth: 0,
    req,
  })
  const person = found.docs[0]
    ? await payload.update({
        collection: 'people',
        id: found.docs[0].id,
        locale: 'ro',
        data: { ...contact, role: role.ro },
        req,
      })
    : await payload.create({
        collection: 'people',
        locale: 'ro',
        data: { ...contact, role: role.ro, publishPhone: false, publishEmail: false } as never,
        req,
      })
  await payload.update({
    collection: 'people',
    id: person.id,
    locale: 'en',
    data: { role: role.en },
    req,
  })

  const routing = await payload.findGlobal({ slug: 'lead-routing', depth: 0, req })
  const id = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : v)
  const routes = (routing.routes ?? [])
    .filter((r) => !(grainLeads as readonly string[]).includes(r.type))
    .map((r) => ({ type: r.type, primary: id(r.primary), fallback: id(r.fallback) ?? null }))
  for (const type of grainLeads) routes.push({ type, primary: person.id, fallback: null })
  await payload.updateGlobal({ slug: 'lead-routing', data: { routes } as never, req })

  await applyGrainQuality(payload, req)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Pages back to Cereale; the base, the requests and the contact are not restored.
  await db.execute(sql`
  UPDATE "pages" SET "department" = 'cereale' WHERE "department" = 'silozuri';
  UPDATE "_pages_v" SET "version_department" = 'cereale' WHERE "version_department" = 'silozuri';
  UPDATE "crops" SET "harvest_order" = NULL;
  UPDATE "_crops_v" SET "version_harvest_order" = NULL;`)
}
