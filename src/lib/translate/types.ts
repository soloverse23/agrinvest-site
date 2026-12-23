import type { Locale } from '@/i18n/config'

export type { Locale }

export const locales: readonly Locale[] = ['ro', 'en']

export const otherLocale = (locale: Locale): Locale => (locale === 'ro' ? 'en' : 'ro')

/** One localized field of one document that was published in the job's language. */
export type Entry = {
  /** `answer`, `seo.title`, `example.rows`. */
  path: string
  /** The source text the other language still matches. */
  old: unknown
  /** Signature of the other language's published text when queued: a later change is a person's. */
  target: string
  /** The other language held a published translation of this field. */
  machine?: true
}

/**
 * No work, only memory: the other language's text of this field came from a translation, so a
 * change of it alone is a correction and makes no job back.
 */
export type Mark = { path: string; machine: true }

export const isMark = (row: Entry | Mark): row is Mark => !('target' in row)

export type JobStatus = 'open' | 'published' | 'failed'

export type Job = {
  id: number
  /** `<collection>:<document id>:<source language>`. */
  ref: string
  collectionSlug: string
  docId: number
  source: Locale
  status: JobStatus
  entries: (Entry | Mark)[]
  /** Results that did not pass the check. */
  attempts: number
  reason?: string | null
  updatedAt?: string
}
