import type { CollectionSlug, GlobalSlug, Payload, SanitizedCollectionConfig } from 'payload'

import { departments } from '@/access/departments'

import { diff, type Change } from './diff'

/**
 * What happened before the activity log existed, rebuilt from what the database still holds:
 * the saved versions of pages, products, guides and the rest, the created and changed times of
 * the other staff sections and of the site settings, and the sign-ins Payload still keeps per
 * account. Nobody recorded who made these changes, so a row names the section, never a person;
 * many documents changed within seconds of each other are folded into one row, since that is a
 * deploy or an import rather than someone at a keyboard.
 */
export type PastEvent = {
  key: string
  at: string
  kind: 'login' | 'create' | 'update' | 'batch'
  section: string
  docId?: string
  docTitle?: string
  userName?: string
  status?: string
  count?: number
  from?: string
  /** A saved version: its changes can be compared with the version before it. */
  versioned?: true
  changes?: Change[]
}

const PER_SOURCE = 500
/** Documents saved this close together belong to one batch. */
const BATCH_GAP_MS = 30_000
const BATCH_MIN_DOCS = 5
/** A document changed this long after it was created was edited, not just imported. */
const EDIT_AFTER_MS = 60_000

/** Sections where staff (not visitors) add documents. */
const staffCreated = new Set([
  'buy-prices',
  'diesel-prices',
  'people',
  'social-posts',
  'media',
  'documents',
  'users',
])

const staffSections = (): Set<string> => {
  const all = new Set<string>(['users'])
  for (const d of Object.values(departments)) for (const s of d.sections) all.add(s)
  return all
}

const titleKey = (config: SanitizedCollectionConfig) => config.admin?.useAsTitle || 'id'

const textOf = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value) return value
  if (typeof value === 'number') return String(value)
  if (value && typeof value === 'object') {
    const map = value as Record<string, unknown>
    if (typeof map.ro === 'string') return map.ro
  }
  return undefined
}

const iso = (v: unknown) => (typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : '')

async function versionEvents(payload: Payload, config: SanitizedCollectionConfig, before: string) {
  const title = titleKey(config)
  const result = await payload.findVersions({
    collection: config.slug as CollectionSlug,
    where: { updatedAt: { less_than: before } },
    sort: '-updatedAt',
    limit: PER_SOURCE,
    depth: 0,
    locale: 'ro',
    overrideAccess: true,
    select: { parent: true, updatedAt: true, version: { [title]: true, _status: true } } as never,
  })
  return result.docs.map((v): PastEvent => {
    const version = (v.version ?? {}) as unknown as Record<string, unknown>
    const parent = v.parent as unknown
    const docId = String(
      typeof parent === 'object' && parent ? (parent as { id: unknown }).id : parent,
    )
    return {
      key: `${config.slug}:v${v.id}`,
      at: iso(v.updatedAt),
      kind: 'update',
      section: config.slug,
      docId,
      docTitle: textOf(version[title]),
      status: typeof version._status === 'string' ? version._status : undefined,
      versioned: true,
    }
  })
}

async function docEvents(payload: Payload, config: SanitizedCollectionConfig, before: string) {
  const title = titleKey(config)
  const result = await payload.find({
    collection: config.slug as CollectionSlug,
    where: { createdAt: { less_than: before } },
    sort: '-updatedAt',
    limit: PER_SOURCE,
    depth: 0,
    locale: 'ro',
    overrideAccess: true,
    select: { [title]: true, createdAt: true, updatedAt: true, filename: true } as never,
  })
  const events: PastEvent[] = []
  for (const doc of result.docs as Record<string, unknown>[]) {
    const docTitle = textOf(doc[title]) ?? textOf(doc.filename)
    const created = iso(doc.createdAt)
    const updated = iso(doc.updatedAt)
    const base = { section: config.slug, docId: String(doc.id), docTitle }
    if (staffCreated.has(config.slug))
      events.push({ ...base, key: `${config.slug}:c${doc.id}`, at: created, kind: 'create' })
    if (updated < before && Date.parse(updated) - Date.parse(created) > EDIT_AFTER_MS)
      events.push({ ...base, key: `${config.slug}:u${doc.id}`, at: updated, kind: 'update' })
  }
  return events
}

async function globalEvents(payload: Payload, before: string) {
  const events: PastEvent[] = []
  for (const global of payload.config.globals) {
    const doc = (await payload
      .findGlobal({
        slug: global.slug as GlobalSlug,
        depth: 0,
        overrideAccess: true,
        select: { updatedAt: true } as never,
      })
      .catch(() => null)) as { updatedAt?: string } | null
    const at = iso(doc?.updatedAt)
    if (at && at < before)
      events.push({ key: `global:${global.slug}`, at, kind: 'update', section: global.slug })
  }
  return events
}

/** The sign-ins Payload keeps on each account (it drops expired ones at the next sign-in). */
async function loginEvents(payload: Payload, before: string) {
  const users = await payload.find({
    collection: 'users',
    limit: 200,
    depth: 0,
    overrideAccess: true,
    showHiddenFields: true,
    select: { name: true, username: true, email: true, sessions: true } as never,
  })
  const events: PastEvent[] = []
  for (const user of users.docs as Record<string, unknown>[]) {
    const sessions = (user.sessions ?? []) as { id: string; createdAt?: string }[]
    const userName = textOf(user.name) ?? textOf(user.username) ?? textOf(user.email)
    for (const s of sessions) {
      const at = iso(s.createdAt)
      if (at && at < before)
        events.push({
          key: `login:${s.id}`,
          at,
          kind: 'login',
          section: 'users',
          docId: String(user.id),
          userName,
        })
    }
  }
  return events
}

/** Folds documents of one section saved within seconds of each other into a batch row. */
export function foldBatches(events: PastEvent[]): PastEvent[] {
  const bySection = new Map<string, PastEvent[]>()
  const out: PastEvent[] = []
  for (const e of events) {
    if (e.kind === 'login') out.push(e)
    else bySection.set(e.section, [...(bySection.get(e.section) ?? []), e])
  }
  for (const [section, list] of bySection) {
    list.sort((a, b) => a.at.localeCompare(b.at))
    let run: PastEvent[] = []
    const flush = () => {
      const docs = new Set(run.map((e) => e.docId))
      if (docs.size >= BATCH_MIN_DOCS)
        out.push({
          key: `${section}:batch:${run[0].at}`,
          at: run[run.length - 1].at,
          from: run[0].at,
          kind: 'batch',
          section,
          count: docs.size,
        })
      else out.push(...run)
      run = []
    }
    for (const e of list) {
      const last = run[run.length - 1]
      if (last && Date.parse(e.at) - Date.parse(last.at) > BATCH_GAP_MS) flush()
      run.push(e)
    }
    if (run.length) flush()
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

/** All past events before `before` (the log's first row), newest first. */
export async function loadHistory(payload: Payload, before: string): Promise<PastEvent[]> {
  const sections = staffSections()
  const jobs: Promise<PastEvent[]>[] = [globalEvents(payload, before), loginEvents(payload, before)]
  for (const collection of Object.values(payload.collections)) {
    const config = collection.config
    if (config.versions) jobs.push(versionEvents(payload, config, before))
    else if (sections.has(config.slug)) jobs.push(docEvents(payload, config, before))
  }
  const settled = await Promise.allSettled(jobs)
  for (const s of settled)
    if (s.status === 'rejected')
      payload.logger.warn({ err: s.reason, msg: 'audit history: a source failed' })
  return foldBatches(settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : [])))
}

/**
 * For the rows on screen: what each saved version changed against the version before it
 * (both languages). A version with nothing before it is the document's creation.
 */
export async function withVersionChanges(
  payload: Payload,
  events: PastEvent[],
): Promise<PastEvent[]> {
  return Promise.all(
    events.map(async (e) => {
      if (!e.versioned || !e.docId) return e
      const result = await payload
        .findVersions({
          collection: e.section as CollectionSlug,
          where: {
            and: [{ parent: { equals: e.docId } }, { updatedAt: { less_than_equal: e.at } }],
          },
          sort: '-updatedAt',
          limit: 2,
          depth: 0,
          locale: 'all',
          overrideAccess: true,
        })
        .catch(() => null)
      if (!result?.docs.length) return e
      const [current, previous] = result.docs
      if (!previous) return { ...e, kind: 'create' as const }
      return { ...e, changes: diff(previous.version, current.version) }
    }),
  )
}
