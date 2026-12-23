/**
 * What the endpoint does: which pieces each open job needs, and publishing a returned translation
 * in the other language.
 */
import {
  ValidationError,
  type CollectionSlug,
  type Field,
  type Payload,
  type PayloadRequest,
} from 'payload'

import { titleOf, write } from '@/lib/audit/record'
import { diff } from '@/lib/audit/diff'
import { slugify } from '@/lib/slugify'

import { checkPiece, romanianDiacritics } from './checks'
import { isTranslated, translationContext } from './config'
import { unitsOf, valueOf, type Unit } from './fields'
import { termsIn, type Term } from './glossary'
import { TagError } from './lexical'
import { slugLookup, translateLink } from './links'
import { buildValue, planPieces, signature, type Planned } from './pieces'
import { findJobs, lockDocument, readState, updateJob, type State } from './store'
import { isMark, otherLocale, type Entry, type Job, type Locale, type Mark } from './types'
import { differs, hashOf } from './value'

type Obj = Record<string, unknown>

export const maxJobs = 5

export type Piece = {
  id: string
  source: string
  previousSource: string | null
  current: string | null
}

export type Offer = {
  id: number
  revision: string
  collection: string
  documentId: number
  from: Locale
  to: Locale
  pieces: Piece[]
  glossary: Term[]
}

type Work = { entry: Entry; unit: Unit; source: unknown; target: unknown; plan: Planned[] }

const fieldsOf = (payload: Payload, collection: string): Field[] =>
  payload.collections[collection as CollectionSlug].config.fields

/** The entries of a job that still need a translation, with the value of both languages. */
export function liveEntries(fields: readonly Field[], published: unknown, job: Job) {
  const units = new Map(unitsOf(fields, published).map((u) => [u.path, u]))
  const to = otherLocale(job.source)
  return job.entries.flatMap((entry) => {
    if (isMark(entry)) return []
    const unit = units.get(entry.path)
    if (!unit) return []
    const source = valueOf(published, unit, job.source) ?? null
    const target = valueOf(published, unit, to) ?? null
    const now = signature(unit.field, source)
    // The source is back to what the translation matches, or someone wrote the translation.
    if (now === signature(unit.field, entry.old)) return []
    if (signature(unit.field, target) !== entry.target) return []
    return [{ entry, unit, source, target }]
  })
}

function workOf(payload: Payload, job: Job, state: State) {
  const to = otherLocale(job.source)
  const live = liveEntries(fieldsOf(payload, job.collectionSlug), state.published, job)
  const work: Work[] = live.map((item) => ({
    ...item,
    plan: planPieces(item.unit.field, item.entry.old, item.source, item.target),
  }))
  const pieces: Piece[] = work.flatMap(({ entry, plan }) =>
    plan.flatMap((p, i) =>
      p.keep
        ? []
        : [
            {
              id: `${entry.path}#${i}`,
              source: p.source.text,
              previousSource: p.previousSource,
              current: p.current,
            },
          ],
    ),
  )
  const revision = hashOf([
    job.id,
    job.source,
    live.map(({ entry, unit, source, target }) => [
      entry.path,
      signature(unit.field, entry.old),
      signature(unit.field, source),
      signature(unit.field, target),
    ]),
  ])
  return { to, work, pieces, revision }
}

/** A job can be worked on if its document is public and no draft waits on it. */
const draftWaits = (state: State) => differs(state.published, state.latest)

/** The open jobs to translate now, oldest first. Published text only. */
export async function listOffers(payload: Payload): Promise<Offer[]> {
  const out: Offer[] = []
  for (const job of await findJobs(payload, { status: { equals: 'open' } })) {
    if (out.length === maxJobs) break
    if (!isTranslated(job.collectionSlug)) continue
    const state = await readState(payload, job.collectionSlug, job.docId)
    if (!state.live || draftWaits(state)) continue
    const { to, work, pieces, revision } = workOf(payload, job, state)
    if (!work.length) continue
    out.push({
      id: job.id,
      revision,
      collection: job.collectionSlug,
      documentId: job.docId,
      from: job.source,
      to,
      pieces,
      glossary: termsIn(
        pieces.map((p) => p.source),
        job.source,
      ),
    })
  }
  return out
}

export type Result = { id: number; revision: string; pieces: Record<string, string> }

export type Outcome = { status: 200 | 409 | 422; body: Obj }

const refused = (error: 'closed' | 'stale' | 'draft-waiting'): Outcome => ({
  status: 409,
  body: { error },
})

/** Links in the rich text, each with its address in the other language. */
async function linkMap(payload: Payload, work: Work[], from: Locale, to: Locale) {
  const urls = new Set<string>()
  const walk = (node: unknown) => {
    const n = node as { fields?: { url?: string }; children?: unknown[] }
    if (n.fields?.url) urls.add(n.fields.url)
    n.children?.forEach(walk)
  }
  for (const { plan } of work) for (const p of plan) if (!p.keep) p.source.run?.tags.forEach(walk)
  const lookup = slugLookup(payload)
  const map = new Map<string, string>()
  for (const url of urls) map.set(url, (await translateLink(url, from, to, lookup)) ?? url)
  return (url: string) => map.get(url) ?? url
}

/** The problems of the returned texts, and the field values if there are none. */
async function check(
  payload: Payload,
  work: Work[],
  asked: Piece[],
  given: Record<string, string>,
  from: Locale,
  to: Locale,
) {
  const problems: { piece: string; checks: string[] }[] = []
  const wanted = new Set(asked.map((p) => p.id))
  for (const id of Object.keys(given))
    if (!wanted.has(id)) problems.push({ piece: id, checks: ['extra-piece'] })
  const texts = new Map<string, string>()
  for (const piece of asked) {
    if (!Object.hasOwn(given, piece.id)) {
      problems.push({ piece: piece.id, checks: ['missing-piece'] })
      continue
    }
    const text = to === 'ro' ? romanianDiacritics(given[piece.id]) : given[piece.id]
    const failed = checkPiece(piece.source, text, from, to)
    if (failed.length) problems.push({ piece: piece.id, checks: failed })
    texts.set(piece.id, text)
  }
  const values = new Map<Unit, unknown>()
  if (problems.length) return { problems, values }
  const mapLink = await linkMap(payload, work, from, to)
  for (const { entry, unit, source, target, plan } of work) {
    const own = asked.filter((p) => p.id.startsWith(`${entry.path}#`))
    try {
      values.set(
        unit,
        buildValue(
          unit.field,
          source,
          target,
          plan,
          own.map((p) => texts.get(p.id)!),
          mapLink,
        ),
      )
    } catch (err) {
      if (!(err instanceof TagError)) throw err
      problems.push({ piece: entry.path, checks: ['tags'] })
    }
  }
  return { problems, values }
}

/** One result at a time per job in this process; the row lock covers other processes. */
const running = new Map<number, Promise<unknown>>()

function inTurn<T>(id: number, task: () => Promise<T>): Promise<T> {
  const next = (running.get(id) ?? Promise.resolve()).then(task, task)
  const settled = next.catch(() => {})
  running.set(id, settled)
  void settled.then(() => {
    if (running.get(id) === settled) running.delete(id)
  })
  return next
}

/** Publishes a returned translation, or refuses it and changes nothing on the document. */
export const acceptResult = (payload: Payload, result: Result): Promise<Outcome> =>
  inTurn(result.id, () => accept(payload, result))

type Problem = { piece: string; checks: string[] }
type Done = { outcome: Outcome; log?: Parameters<typeof write>[1] }

/** Counts a result that did not pass; the second one ends the job. */
async function notPassed(
  payload: Payload,
  job: Job,
  problems: Problem[],
  req?: PayloadRequest,
): Promise<Done> {
  const attempts = (job.attempts ?? 0) + 1
  const status = attempts >= 2 ? 'failed' : 'open'
  const reason = [...new Set(problems.flatMap((p) => p.checks))].join(', ').slice(0, 200)
  await updateJob(payload, job.id, { attempts, status, reason }, req)
  const body = { error: 'check-failed', reason, problems, jobStatus: status }
  return { outcome: { status: 422, body } }
}

async function accept(payload: Payload, result: Result): Promise<Outcome> {
  const byId = { id: { equals: result.id } }
  const [found] = await findJobs(payload, byId)
  if (!found || found.status !== 'open' || !isTranslated(found.collectionSlug))
    return refused('closed')

  const transaction = (await payload.db.beginTransaction()) ?? undefined
  // A new object for every call: the Local API fills in the one it is given.
  const tx = () => ({ transactionID: transaction }) as unknown as PayloadRequest
  let done: Done
  try {
    done = await apply(payload, result, found, tx)
    if (transaction) await payload.db.commitTransaction(transaction)
  } catch (err) {
    if (transaction) await payload.db.rollbackTransaction(transaction)
    // Publishing validates the whole document in that language, also what the job left alone.
    // Payload has already ended the transaction, so the attempt is counted outside it.
    if (!(err instanceof ValidationError)) throw err
    const [job] = await findJobs(payload, byId)
    if (!job || job.status !== 'open') return refused('closed')
    const problems = err.data.errors.map((e) => ({
      piece: e.path,
      checks: [`field-rule ${e.path}`],
    }))
    return (await notPassed(payload, job, problems)).outcome
  }
  // Only what was committed is logged; a failed log write does not undo the publish.
  if (done.log) await write(payload, done.log)
  return done.outcome
}

async function apply(
  payload: Payload,
  result: Result,
  found: Job,
  tx: () => PayloadRequest,
): Promise<Done> {
  const { collectionSlug, docId } = found
  // First the lock, then the reads: nothing can be published or saved between them and the write.
  await lockDocument(payload, collectionSlug, docId, tx())
  const [job] = await findJobs(payload, { id: { equals: result.id } }, tx())
  if (!job || job.status !== 'open') return { outcome: refused('closed') }
  const state = await readState(payload, collectionSlug, docId, tx())
  if (!state.live) return { outcome: refused('stale') }
  if (draftWaits(state)) return { outcome: refused('draft-waiting') }
  const { to, work, pieces, revision } = workOf(payload, job, state)
  if (!work.length || revision !== result.revision) return { outcome: refused('stale') }

  const { problems, values } = await check(payload, work, pieces, result.pieces, job.source, to)
  if (problems.length) return notPassed(payload, job, problems, tx())

  const log = await publish(payload, job, to, values, tx)
  // The row stays, with a mark for every field translated by now: see `Mark`.
  const done = new Set(work.map((w) => w.entry.path))
  const marks: Mark[] = job.entries
    .filter((e) => e.machine || done.has(e.path))
    .map((e) => ({ path: e.path, machine: true }))
  const closed = { entries: marks, status: 'published' as const, attempts: 0, reason: null }
  await updateJob(payload, job.id, closed, tx())
  return { outcome: { status: 200, body: { ok: true, status: 'published' } }, log }
}

/**
 * Publishes these fields in the other language and nothing else; returns the activity log's row.
 * Payload builds a publish on the newest version, so this is only for a document without a
 * waiting draft: there the newest version is the published one.
 */
async function publish(
  payload: Payload,
  job: Job,
  to: Locale,
  values: Map<Unit, unknown>,
  tx: () => PayloadRequest,
): Promise<Done['log']> {
  const collection = job.collectionSlug as CollectionSlug
  const options = {
    collection,
    id: job.docId,
    depth: 0,
    locale: to,
    fallbackLocale: false,
    overrideAccess: true,
  } as const
  const current = (await payload.findByID({ ...options, req: tx() })) as unknown as Obj

  const data: Obj = {}
  for (const [unit, value] of values) {
    const [top, ...rest] = unit.segments as [string, ...Unit['segments']]
    if (!rest.length) {
      data[top] = value
      continue
    }
    data[top] ??= structuredClone(current[top]) ?? {}
    let at = data[top] as Obj
    rest.forEach((segment, i) => {
      if (typeof segment !== 'string')
        at = (at as unknown as Obj[]).find((r) => String(r.id) === segment.row)!
      else if (i === rest.length - 1) at[segment] = value
      else at = (at[segment] ??= {}) as Obj
    })
  }
  // A translated title never changes an address that exists. A missing one is made here: on a
  // publish, Payload checks the address before its own generator has set it.
  if ('generateSlug' in current) {
    const title = String(data.title ?? current.title ?? '')
    Object.assign(data, { slug: current.slug || slugify(title), generateSlug: false })
  }

  const published = (await payload.update({
    ...options,
    data: { ...data, _status: 'published' } as never,
    context: { [translationContext]: true },
    req: tx(),
  })) as unknown as Obj

  return {
    action: 'publish',
    section: collection,
    docId: String(job.docId),
    docTitle: titleOf(payload.collections[collection].config, published),
    locale: to,
    changes: diff(current, published),
    userName: 'Traducere automată',
  }
}
