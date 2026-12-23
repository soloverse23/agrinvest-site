/**
 * A staff account's publish queues what the other language is missing. The publish itself is
 * never changed, and an error here never fails it: the job rows are written outside its
 * transaction and everything is caught.
 */
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  CollectionConfig,
  PayloadRequest,
} from 'payload'
import { isDeepStrictEqual } from 'node:util'

import { staffRequest } from '@/access'

import { translationContext, translationEnabled } from './config'
import { planPublish } from './plan'
import { createJob, deleteJobs, jobsOf, readState, refOf, updateJob } from './store'
import { isMark, locales, type Job } from './types'

type Obj = Record<string, unknown>

const active = (req: PayloadRequest) =>
  translationEnabled() && staffRequest(req) && !req.context?.[translationContext]

const report = (req: PayloadRequest, err: unknown, what: string) =>
  req.payload.logger.error({ err, msg: `translation: ${what}` })

/** What each document published before this save, by request. */
const befores = new WeakMap<PayloadRequest, Map<string, Obj | null>>()
const keyOf = (slug: string, id: unknown) => `${slug}:${id ?? 'new'}`

const beforeChange =
  (slug: string): CollectionBeforeChangeHook =>
  async ({ data, originalDoc, operation, req }) => {
    try {
      // Draft saves, unpublishing and version restores are not publishes.
      if (!active(req) || data?._status !== 'published' || req.context.isRestoringVersion)
        return data
      const id = operation === 'create' ? undefined : (originalDoc as { id?: number })?.id
      const before =
        id === undefined ? null : (await readState(req.payload, slug, id, req)).published
      const map = befores.get(req) ?? new Map<string, Obj | null>()
      befores.set(req, map.set(keyOf(slug, id), before))
    } catch (err) {
      report(req, err, `could not read ${slug} before the publish`)
    }
    return data
  }

const afterChange =
  (config: CollectionConfig): CollectionAfterChangeHook =>
  async ({ doc, operation, req }) => {
    const slug = config.slug
    try {
      const id = (doc as { id: number }).id
      const map = befores.get(req)
      const key = keyOf(slug, operation === 'create' ? undefined : id)
      if (!map?.has(key)) return doc
      const before = map.get(key)
      map.delete(key)

      const state = await readState(req.payload, slug, id, req)
      if (!state.live) return doc
      const jobs = await jobsOf(req.payload, slug, id)
      const bySource = Object.fromEntries(jobs.map((j) => [j.source, j])) as Partial<
        Record<Job['source'], Job>
      >
      const plan = planPublish(config.fields, before, state.published, {
        ro: bySource.ro?.entries,
        en: bySource.en?.entries,
      })

      for (const source of locales) {
        const job = bySource[source]
        const entries = plan.entries[source]
        if (!entries.length) {
          if (job) await deleteJobs(req.payload, [job.id])
          continue
        }
        // Nothing new for this row: its date stays that of the automatic publish.
        if (job && !plan.touched[source] && isDeepStrictEqual(entries, job.entries)) continue
        // A newer text opens a failed or published job again; so does a row left with marks only,
        // which has nothing that failed and no publish of this date.
        const idle = entries.every(isMark)
        const status =
          !idle && !plan.touched[source] && job?.status === 'failed' ? 'failed' : 'open'
        const fresh = idle || plan.touched[source] ? { attempts: 0, reason: null } : {}
        if (job) await updateJob(req.payload, job.id, { entries, status, ...fresh })
        else
          await createJob(req.payload, {
            ref: refOf(slug, id, source),
            collectionSlug: slug,
            docId: id,
            source,
            status,
            entries,
            attempts: 0,
          })
      }
    } catch (err) {
      report(req, err, `could not queue ${slug}`)
    }
    return doc
  }

const afterDelete =
  (slug: string): CollectionAfterDeleteHook =>
  async ({ doc, id, req }) => {
    try {
      if (translationEnabled()) {
        const jobs = await jobsOf(req.payload, slug, id as number)
        await deleteJobs(
          req.payload,
          jobs.map((j) => j.id),
        )
      }
    } catch (err) {
      report(req, err, `could not remove the jobs of ${slug} ${id}`)
    }
    return doc
  }

export const withHooks = (config: CollectionConfig): CollectionConfig => ({
  ...config,
  hooks: {
    ...config.hooks,
    beforeChange: [...(config.hooks?.beforeChange ?? []), beforeChange(config.slug)],
    afterChange: [...(config.hooks?.afterChange ?? []), afterChange(config)],
    afterDelete: [...(config.hooks?.afterDelete ?? []), afterDelete(config.slug)],
  },
})
