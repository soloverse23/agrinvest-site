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
}

export type JobStatus = 'open' | 'published' | 'failed'

export type Job = {
  id: number
  /** `<collection>:<document id>:<source language>`. */
  ref: string
  collectionSlug: string
  docId: number
  source: Locale
  status: JobStatus
  entries: Entry[]
  /** Results that did not pass the check. */
  attempts: number
  reason?: string | null
  updatedAt?: string
}
