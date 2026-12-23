/**
 * What one publish means for the translation jobs of a document, per localized field. Pure: it
 * compares what was published before with what is published now.
 */
import type { Field } from 'payload'

import { unitsOf, valueOf } from './fields'
import { signature } from './pieces'
import { locales, otherLocale, type Entry, type Locale } from './types'

export type Planning = {
  entries: Record<Locale, Entry[]>
  /** True where the publish added or changed something to translate. */
  touched: Record<Locale, boolean>
}

export function planPublish(
  fields: readonly Field[],
  before: unknown,
  after: unknown,
  open: Partial<Record<Locale, Entry[]>>,
): Planning {
  const maps = {
    ro: new Map((open.ro ?? []).map((e) => [e.path, e])),
    en: new Map((open.en ?? []).map((e) => [e.path, e])),
  }
  const touched = { ro: false, en: false }

  for (const unit of unitsOf(fields, after)) {
    const path = unit.path
    const value = (doc: unknown, l: Locale) => (doc ? (valueOf(doc, unit, l) ?? null) : null)
    const now = (l: Locale) => signature(unit.field, value(after, l))
    const changed = {
      ro: now('ro') !== signature(unit.field, value(before, 'ro')),
      en: now('en') !== signature(unit.field, value(before, 'en')),
    }
    if (changed.ro && changed.en) {
      maps.ro.delete(path)
      maps.en.delete(path)
      continue
    }
    const source = locales.find((l) => changed[l])
    if (!source) continue
    const target = otherLocale(source)
    // This language was waiting for a translation, or holds one: a person has now written it.
    if (maps[target].delete(path)) continue
    const known = maps[source].get(path)
    const old = known ? known.old : value(before, source)
    if (signature(unit.field, old) === now(source)) maps[source].delete(path)
    else {
      maps[source].set(path, { path, old, target: now(target) })
      touched[source] = true
    }
  }
  return { entries: { ro: [...maps.ro.values()], en: [...maps.en.values()] }, touched }
}
