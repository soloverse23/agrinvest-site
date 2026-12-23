/**
 * Raw reads of a document (every language at once, no hooks, the request's locale untouched)
 * and the rows of `translation-jobs`.
 */
import { sql } from '@payloadcms/db-postgres'
import {
  isolateObjectProperty,
  type CollectionSlug,
  type Payload,
  type PayloadRequest,
  type Where,
} from 'payload'

import { jobsSlug } from './config'
import type { Job, Locale } from './types'

type Obj = Record<string, unknown>

/** For Local API calls inside a request: same transaction, but its locale stays as it is. */
export const sameTransaction = (req: PayloadRequest): PayloadRequest =>
  isolateObjectProperty(req, ['locale', 'fallbackLocale', 'context', 'query'])

const readMain = (payload: Payload, collection: string, id: number, req?: PayloadRequest) =>
  payload.db.findOne<never>({
    collection: collection as CollectionSlug,
    where: { id: { equals: id } },
    req,
  }) as Promise<Obj | null>

async function readVersion(
  payload: Payload,
  collection: string,
  id: number,
  which: Where,
  req?: PayloadRequest,
): Promise<Obj | null> {
  const { docs } = await payload.db.findVersions<Obj>({
    collection: collection as CollectionSlug,
    where: { and: [{ parent: { equals: id } }, which] },
    sort: '-updatedAt',
    limit: 1,
    pagination: false,
    req,
  })
  return (docs[0]?.version as Obj | undefined) ?? null
}

export type State = {
  /** The document is public now. */
  live: boolean
  /** What is public, or was until it was taken off the site; `null` if never published. */
  published: Obj | null
  /** The newest version, drafts included. */
  latest: Obj | null
}

export async function readState(
  payload: Payload,
  collection: string,
  id: number,
  req?: PayloadRequest,
): Promise<State> {
  const main = await readMain(payload, collection, id, req)
  const live = main?._status === 'published'
  return {
    live,
    published: live
      ? main
      : await readVersion(
          payload,
          collection,
          id,
          { 'version._status': { equals: 'published' } },
          req,
        ),
    latest: (await readVersion(payload, collection, id, { latest: { equals: true } }, req)) ?? main,
  }
}

export const refOf = (collection: string, id: number, source: Locale) =>
  `${collection}:${id}:${source}`

/** Writes outside the caller's transaction must not open one of their own. */
const scope = (req?: PayloadRequest) =>
  req ? { req: sameTransaction(req) } : { disableTransaction: true }

export async function findJobs(
  payload: Payload,
  where: Where,
  req?: PayloadRequest,
): Promise<Job[]> {
  const { docs } = await payload.find({
    collection: jobsSlug as CollectionSlug,
    where,
    sort: 'createdAt',
    depth: 0,
    pagination: false,
    overrideAccess: true,
    ...(req ? { req: sameTransaction(req) } : {}),
  })
  return (docs as unknown as Job[]).map((j) => ({ ...j, entries: j.entries ?? [] }))
}

export const jobsOf = (payload: Payload, collection: string, id: number, req?: PayloadRequest) =>
  findJobs(
    payload,
    { and: [{ collectionSlug: { equals: collection } }, { docId: { equals: id } }] },
    req,
  )

export async function createJob(payload: Payload, job: Omit<Job, 'id'>): Promise<void> {
  await payload.create({
    collection: jobsSlug as CollectionSlug,
    data: job as never,
    overrideAccess: true,
    ...scope(),
  })
}

export async function updateJob(
  payload: Payload,
  id: number,
  data: Partial<Job>,
  req?: PayloadRequest,
): Promise<void> {
  await payload.update({
    collection: jobsSlug as CollectionSlug,
    id,
    data: data as never,
    overrideAccess: true,
    ...scope(req),
  })
}

export async function deleteJobs(payload: Payload, ids: number[]): Promise<void> {
  if (!ids.length) return
  await payload.delete({
    collection: jobsSlug as CollectionSlug,
    where: { id: { in: ids } },
    overrideAccess: true,
    ...scope(),
  })
}

type Db = { execute: (query: ReturnType<typeof sql>) => Promise<unknown> }

/**
 * Holds the document's row until the transaction ends. A publish updates that row and a draft
 * save inserts a version that refers to it, so both wait (Postgres only).
 */
export async function lockDocument(
  payload: Payload,
  collection: string,
  id: number,
  req: PayloadRequest,
): Promise<void> {
  const adapter = payload.db as unknown as { sessions?: Record<string, { db: Db }> }
  const transaction = req.transactionID ? await req.transactionID : undefined
  const db = transaction ? adapter.sessions?.[String(transaction)]?.db : undefined
  const table = sql.identifier(collection.replaceAll('-', '_'))
  await db?.execute(sql`SELECT id FROM ${table} WHERE id = ${id} FOR UPDATE`)
}
