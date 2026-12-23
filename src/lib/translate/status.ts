/** The one line about a document's translation that the panel shows. */
import type { CollectionSlug, Payload } from 'payload'

import { translationEnabled } from './config'
import { liveEntries } from './jobs'
import { jobsOf, readState } from './store'
import { otherLocale, type Locale } from './types'

const texts = {
  waiting: { ro: 'Traducerea este în așteptare.', en: 'Translation is waiting.' },
  failed: {
    ro: 'Traducerea automată nu a trecut verificarea. Vă rugăm să actualizați textul manual.',
    en: 'The automatic translation did not pass the check. Please update the text by hand.',
  },
}

const published = {
  en: {
    ro: (day: string) => `Traducerea în engleză a fost publicată automat pe ${day}.`,
    en: (day: string) => `The English translation was published automatically on ${day}.`,
  },
  ro: {
    ro: (day: string) => `Traducerea în română a fost publicată automat pe ${day}.`,
    en: (day: string) => `The Romanian translation was published automatically on ${day}.`,
  },
}

const dayOf = new Intl.DateTimeFormat('ro-RO', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Bucharest',
})

/** `null` if the feature is off or there is nothing to say. */
export async function statusLine(
  payload: Payload,
  collection: string,
  id: number,
  lang: Locale,
): Promise<string | null> {
  if (!translationEnabled()) return null
  const jobs = await jobsOf(payload, collection, id)
  if (!jobs.length) return null
  if (jobs.some((j) => j.status === 'failed')) return texts.failed[lang]
  const state = await readState(payload, collection, id)
  const fields = payload.collections[collection as CollectionSlug].config.fields
  const waiting = jobs.some(
    (j) => j.status === 'open' && liveEntries(fields, state.published, j).length,
  )
  if (waiting) return texts.waiting[lang]
  const done = jobs
    .filter((j) => j.status === 'published')
    .sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!))[0]
  if (!done) return null
  return published[otherLocale(done.source)][lang](dayOf.format(new Date(done.updatedAt!)))
}
