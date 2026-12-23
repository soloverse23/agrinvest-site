/**
 * The texts published before this existed: where the Romanian changed after the English last
 * did. Run by an administrator, who sees the plan first (`/api/translate-catchup`).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import type { CollectionSlug, Payload } from 'payload'

import { unitsOf, valueOf } from './fields'
import { signature } from './pieces'
import { createJob, jobsOf, readState, refOf, updateJob } from './store'
import { isMark, type Entry } from './types'

type Obj = Record<string, unknown>

/** The credit pages: their Romanian text changed before there was any translation. */
const collections = ['finance-products'] as const

export type CatchupItem = {
  collection: string
  id: number
  title: string
  fields: string[]
}

type Found = CatchupItem & { entries: Entry[]; state: string }

async function find(payload: Payload): Promise<Found[]> {
  const out: Found[] = []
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
      const title = (state.published!.title as Obj | undefined)?.ro
      out.push({
        collection,
        id,
        title: typeof title === 'string' ? title : '',
        fields: entries.map((e) => e.path),
        entries,
        state: marks.join('\n'),
      })
    }
  }
  return out
}

/** Bound to the signed-in user and to exactly this plan. */
const codeOf = (payload: Payload, user: number, found: Found[]) =>
  createHmac('sha256', payload.secret)
    .update(JSON.stringify(['catch-up', user, found.map((f) => [f.collection, f.id, f.state])]))
    .digest('hex')

const sameCode = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const shown = (found: Found[]): CatchupItem[] =>
  found.map(({ collection, id, title, fields }) => ({ collection, id, title, fields }))

export async function catchupPlan(payload: Payload, user: number) {
  const found = await find(payload)
  return { plan: shown(found), code: found.length ? codeOf(payload, user, found) : null }
}

/** Creates the jobs only if the plan is still the one the user saw. */
export async function catchupRun(payload: Payload, user: number, code: string) {
  const found = await find(payload)
  if (!found.length || !sameCode(code, codeOf(payload, user, found))) return null
  for (const item of found) {
    const job = (await jobsOf(payload, item.collection, item.id)).find((j) => j.source === 'ro')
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
