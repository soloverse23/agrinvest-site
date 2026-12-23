/**
 * The texts published before this existed: where the Romanian changed after the English last
 * did; and the failed jobs that still have work. Run by an administrator, who sees the plan first
 * (`/api/translate-catchup`).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import type { CollectionSlug, Payload } from 'payload'

import { isTranslated } from './config'
import { unitsOf, valueOf } from './fields'
import { liveEntries } from './jobs'
import { signature } from './pieces'
import { createJob, findJobs, jobsOf, readState, refOf, updateJob } from './store'
import { isMark, otherLocale, type Entry, type Locale } from './types'

type Obj = Record<string, unknown>

/** The credit pages: their Romanian text changed before there was any translation. */
const collections = ['finance-products'] as const

export type CatchupItem = {
  collection: string
  id: number
  title: string
  from: Locale
  to: Locale
  /** Still to translate. */
  fields: string[]
  /** The row of this document and direction failed; confirming opens it again. */
  failedBefore: boolean
  /** Why it failed. */
  reason?: string | null
}

/** `entries` are the ones to add to the row; those of a failed row stay as they are. */
type Found = CatchupItem & { entries: Entry[]; state: string }

const titleIn = (doc: Obj) => {
  const title = doc.title as Obj | undefined
  const text = title?.ro ?? title?.en
  return typeof text === 'string' ? text : ''
}

/** The failed jobs of public documents that still have something to translate. */
async function findFailed(payload: Payload): Promise<Found[]> {
  const out: Found[] = []
  for (const job of await findJobs(payload, { status: { equals: 'failed' } })) {
    const { collectionSlug: collection, docId: id, source: from, reason = null } = job
    if (!isTranslated(collection)) continue
    const state = await readState(payload, collection, id)
    if (!state.live) continue
    const { fields } = payload.collections[collection as CollectionSlug].config
    const live = liveEntries(fields, state.published, job)
    if (!live.length) continue
    out.push({
      collection,
      id,
      title: titleIn(state.published!),
      from,
      to: otherLocale(from),
      fields: live.map((l) => l.entry.path),
      failedBefore: true,
      reason,
      entries: [],
      state: JSON.stringify([
        reason,
        live.map(({ entry, unit, source, target }) => [
          entry.path,
          signature(unit.field, entry.old),
          signature(unit.field, source),
          signature(unit.field, target),
        ]),
      ]),
    })
  }
  return out
}

async function find(payload: Payload): Promise<Found[]> {
  // One item per row, by its `ref`.
  const out = new Map(
    (await findFailed(payload)).map((f) => [refOf(f.collection, f.id, f.from), f]),
  )
  for (const collection of collections) {
    const config = payload.collections[collection as CollectionSlug].config
    const { docs } = await payload.find({
      collection,
      where: { _status: { equals: 'published' } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
      sort: 'id',
    })
    for (const { id } of docs as unknown as { id: number }[]) {
      const state = await readState(payload, collection, id)
      if (!state.live) continue
      const versions = (
        await payload.db.findVersions<Obj>({
          collection,
          where: {
            and: [{ parent: { equals: id } }, { 'version._status': { equals: 'published' } }],
          },
          sort: 'updatedAt',
          pagination: false,
        })
      ).docs.map((v) => v.version as Obj)
      const history = [...versions, state.published!]
      // Left alone: what already waits, and Romanian that is itself a translation of the English.
      const skipped = new Set(
        (await jobsOf(payload, collection, id)).flatMap((j) =>
          j.entries.filter((e) => !isMark(e) || j.source === 'en').map((e) => e.path),
        ),
      )
      const entries: Entry[] = []
      const marks: string[] = []
      for (const unit of unitsOf(config.fields, state.published)) {
        if (skipped.has(unit.path)) continue
        const at = (doc: Obj, l: 'ro' | 'en') => valueOf(doc, unit, l) ?? null
        const sig = (doc: Obj, l: 'ro' | 'en') => signature(unit.field, at(doc, l))
        // The last version in which the English changed: the Romanian it was written for.
        let written = 0
        history.forEach((doc, i) => {
          if (i && sig(doc, 'en') !== sig(history[i - 1], 'en')) written = i
        })
        const then = history[written]
        if (sig(state.published!, 'ro') === sig(then, 'ro')) continue
        entries.push({ path: unit.path, old: at(then, 'ro'), target: sig(state.published!, 'en') })
        marks.push(
          [
            unit.path,
            sig(then, 'ro'),
            sig(state.published!, 'ro'),
            sig(state.published!, 'en'),
          ].join(' '),
        )
      }
      if (!entries.length) continue
      const ref = refOf(collection, id, 'ro')
      const failed = out.get(ref)
      const paths = entries.map((e) => e.path)
      out.set(ref, {
        collection,
        id,
        title: titleIn(state.published!),
        from: 'ro',
        to: 'en',
        failedBefore: false,
        ...failed,
        fields: [...(failed?.fields ?? []), ...paths],
        entries,
        state: [...(failed ? [failed.state] : []), ...marks].join('\n'),
      })
    }
  }
  return [...out.keys()].sort().map((ref) => out.get(ref)!)
}

/** Bound to the signed-in user and to exactly this plan. */
const codeOf = (payload: Payload, user: number, found: Found[]) =>
  createHmac('sha256', payload.secret)
    .update(
      JSON.stringify([
        'catch-up',
        user,
        found.map((f) => [f.collection, f.id, f.from, f.failedBefore, f.state]),
      ]),
    )
    .digest('hex')

const sameCode = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const shown = (found: Found[]): CatchupItem[] =>
  found.map((f) => ({
    collection: f.collection,
    id: f.id,
    title: f.title,
    from: f.from,
    to: f.to,
    fields: f.fields,
    failedBefore: f.failedBefore,
    ...(f.failedBefore ? { reason: f.reason } : {}),
  }))

export async function catchupPlan(payload: Payload, user: number) {
  const found = await find(payload)
  return { plan: shown(found), code: found.length ? codeOf(payload, user, found) : null }
}

/** Creates and reopens the jobs only if the plan is still the one the user saw. */
export async function catchupRun(payload: Payload, user: number, code: string) {
  const found = await find(payload)
  if (!found.length || !sameCode(code, codeOf(payload, user, found))) return null
  for (const item of found) {
    const job = (await jobsOf(payload, item.collection, item.id)).find(
      (j) => j.source === item.from,
    )
    // A field found here may have a mark: its new entry takes the mark's place and keeps it.
    const fresh = new Set(item.entries.map((e) => e.path))
    const marked = new Set(job?.entries.filter(isMark).map((e) => e.path))
    if (job)
      await updateJob(payload, job.id, {
        entries: [
          ...job.entries.filter((e) => !fresh.has(e.path)),
          ...item.entries.map((e) => (marked.has(e.path) ? { ...e, machine: true as const } : e)),
        ],
        status: 'open',
        attempts: 0,
        reason: null,
      })
    else
      await createJob(payload, {
        ref: refOf(item.collection, item.id, 'ro'),
        collectionSlug: item.collection,
        docId: item.id,
        source: 'ro',
        status: 'open',
        entries: item.entries,
        attempts: 0,
      })
  }
  return shown(found)
}
