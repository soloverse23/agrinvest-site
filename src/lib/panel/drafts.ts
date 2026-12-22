import type { CollectionSlug, PayloadRequest, Where } from 'payload'

import { staffRequest } from '@/access'
import { adminRequest } from '@/access/departments'
import { canPreview, isPreviewable, previewHref } from '@/lib/preview/collections'

import { editScope } from './access'
import { configOf, editHref, pick, rowTitle, titleField, type PanelLang } from './sections'

/**
 * "Ciorne": the documents whose newest version is an unpublished draft (the meaning
 * `list-drafts.sql` uses), of the collections and documents the account may EDIT.
 */

type Who = Pick<PayloadRequest, 'payload' | 'user'>

/** Documents read per query. Every draft is counted; only the newest `keep` are held. */
const BATCH = 200

export type DraftDoc = {
  slug: CollectionSlug
  id: number
  updatedAt: string
  doc: Record<string, unknown>
}
export type DraftGroup = { total: number; docs: DraftDoc[] }
export type Drafts = {
  /** A public version is on the site and a newer draft waits. */
  changed: DraftGroup
  /** Never published, or taken off the site. */
  unpublished: DraftGroup
}

/** The drafts query of each collection the account may edit anything in. */
async function scopes(who: Who): Promise<{ slug: CollectionSlug; where: Where }[]> {
  if (!staffRequest(who)) return []
  const found = await Promise.all(
    who.payload.config.collections
      .filter((c) => c.versions?.drafts)
      .map(async (c) => {
        const slug = c.slug as CollectionSlug
        const scope = await editScope(who as PayloadRequest, slug)
        if (scope === false) return null
        const draft: Where = { _status: { equals: 'draft' } }
        return { slug, where: scope === true ? draft : { and: [draft, scope] } }
      }),
  )
  return found.filter((x) => x !== null)
}

/** How many drafts wait, or null for an account with nothing to edit that has drafts. */
export async function countDrafts(who: Who): Promise<number | null> {
  const list = await scopes(who)
  if (!list.length) return null
  const counts = await Promise.all(
    list.map(async ({ slug, where }) => {
      const { totalDocs } = await who.payload.find({
        collection: slug,
        where,
        draft: true,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        select: { updatedAt: true } as never,
      })
      return totalDocs
    }),
  )
  return counts.reduce((a, b) => a + b, 0)
}

const newest = (docs: DraftDoc[], keep: number) =>
  docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, keep)

/** Both groups with their full counts and their newest `keep` documents. Null as above. */
export async function findDrafts(who: Who, keep: number): Promise<Drafts | null> {
  const list = await scopes(who)
  if (!list.length) return null
  const out: Drafts = { changed: { total: 0, docs: [] }, unpublished: { total: 0, docs: [] } }
  for (const { slug, where } of list) {
    const config = configOf(who.payload, slug)!
    const title = titleField(config)
    const select: Record<string, true> = { updatedAt: true }
    for (const name of [title, 'slug', 'section'])
      if (name !== 'id' && config.flattenedFields.some((f) => f.name === name)) select[name] = true
    for (let page = 1, more = true; more; page++) {
      const result = await who.payload.find({
        collection: slug,
        where,
        draft: true,
        depth: 0,
        limit: BATCH,
        page,
        sort: '-updatedAt',
        locale: 'ro',
        overrideAccess: true,
        select: select as never,
      })
      const docs = result.docs as unknown as Record<string, unknown>[]
      more = docs.length === BATCH && page * BATCH < result.totalDocs
      if (!docs.length) break
      // The published copy lives in the main table; the draft above is the newer version.
      const live = await who.payload.find({
        collection: slug,
        where: {
          and: [{ id: { in: docs.map((d) => d.id) } }, { _status: { equals: 'published' } }],
        },
        depth: 0,
        limit: docs.length,
        pagination: false,
        overrideAccess: true,
        select: { updatedAt: true } as never,
      })
      const published = new Set((live.docs as unknown as { id: number }[]).map((d) => d.id))
      for (const doc of docs) {
        const group = published.has(doc.id as number) ? out.changed : out.unpublished
        group.total++
        group.docs.push({ slug, id: doc.id as number, updatedAt: String(doc.updatedAt), doc })
      }
      out.changed.docs = newest(out.changed.docs, keep)
      out.unpublished.docs = newest(out.unpublished.docs, keep)
    }
  }
  return out
}

export type SavedBy = { kind: 'self' | 'other' | 'unknown' } | { kind: 'name'; name: string }

/**
 * The log entry of the save that made this version: the same request writes it just after the
 * version, so an earlier entry belongs to an earlier save, even one a moment before. A save by
 * a script, or one with nothing changed, has no entry, and then nobody is named.
 */
const saveEntry = (row: DraftDoc): Where => {
  const at = Date.parse(row.updatedAt)
  return {
    and: [
      { section: { equals: row.slug } },
      { docId: { equals: String(row.id) } },
      { action: { in: ['create', 'update', 'unpublish'] } },
      { draft: { equals: true } },
      { createdAt: { greater_than_equal: new Date(at).toISOString() } },
      { createdAt: { less_than_equal: new Date(at + 60_000).toISOString() } },
    ],
  }
}

/**
 * The one read of the admin-only activity log made for a department: was the last save of this
 * version this account's own? It answers yes, no or unknown; no name or other field leaves it.
 * Only call it for a document the account may edit (`findDrafts` returns no others).
 */
async function ownSave(who: Who, row: DraftDoc): Promise<'self' | 'other' | 'unknown'> {
  const { docs } = await who.payload.find({
    collection: 'audit-log',
    where: saveEntry(row),
    sort: 'createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: true,
    select: { user: true },
  })
  const user = docs[0]?.user
  const id = user && typeof user === 'object' ? (user as { id: number }).id : user
  if (!id) return 'unknown'
  return id === who.user?.id ? 'self' : 'other'
}

/** Who saved the newest version: the name for the admin, for others only whether it was them. */
async function savedBy(who: Who, row: DraftDoc): Promise<SavedBy> {
  if (!staffRequest(who)) return { kind: 'unknown' }
  if (!adminRequest(who)) return { kind: await ownSave(who, row) }
  const { docs } = await who.payload.find({
    collection: 'audit-log',
    where: saveEntry(row),
    sort: 'createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: false,
    user: who.user,
    select: { userName: true },
  })
  const name = docs[0]?.userName
  return name ? { kind: 'name', name } : { kind: 'unknown' }
}

export type DraftRow = {
  key: string
  title: string
  type: string
  saved: string
  updatedAt: string
  by: string
  href: string
  preview: string | null
  published: boolean
}

const byText = {
  self: { ro: 'dumneavoastră', en: 'your account' },
  other: { ro: 'alt cont', en: 'another account' },
  unknown: { ro: 'necunoscut', en: 'unknown' },
}

/** Romanian time, whatever the server's own time zone. */
export const savedAt = (value: string, lang: PanelLang) =>
  new Intl.DateTimeFormat(lang === 'ro' ? 'ro-RO' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Bucharest',
  }).format(new Date(value))

/** The rows as shown. */
export async function draftRows(
  who: Who,
  docs: DraftDoc[],
  published: boolean,
  lang: PanelLang,
): Promise<DraftRow[]> {
  const admin = who.payload.config.routes.admin
  return Promise.all(
    docs.map(async (row) => {
      const config = configOf(who.payload, row.slug)!
      const by = await savedBy(who, row)
      return {
        key: `${row.slug}-${row.id}`,
        title: rowTitle(config, row.doc),
        type: pick(config.labels?.singular, lang, row.slug),
        saved: savedAt(row.updatedAt, lang),
        updatedAt: row.updatedAt,
        by: by.kind === 'name' ? by.name : byText[by.kind][lang],
        href: editHref(admin, row.slug, row.id),
        preview:
          isPreviewable(row.slug) && canPreview(row.slug, row.doc)
            ? previewHref(row.slug, row.id)
            : null,
        published,
      }
    }),
  )
}
