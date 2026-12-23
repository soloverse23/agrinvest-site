/**
 * What one publish means for the translation jobs of a document, per localized field. Pure: it
 * compares what was published before with what is published now.
 */
import type { Field } from 'payload'

import { unitsOf, valueOf } from './fields'
import { signature } from './pieces'
import { isMark, locales, otherLocale, type Entry, type Locale, type Mark } from './types'

export type Planning = {
  entries: Record<Locale, (Entry | Mark)[]>
  /** True where the publish added or changed something to translate. */
  touched: Record<Locale, boolean>
}

export function planPublish(
  fields: readonly Field[],
  before: unknown,
  after: unknown,
  open: Partial<Record<Locale, (Entry | Mark)[]>>,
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
    const held = maps[target].get(path)
    if (held) {
      if (held.machine) maps[target].set(path, { path, machine: true })
      else maps[target].delete(path)
      continue
    }
    const known = maps[source].get(path)
    const old = known && !isMark(known) ? known.old : value(before, source)
    const mark = known?.machine ? ({ machine: true } as const) : null
    if (signature(unit.field, old) !== now(source)) {
      maps[source].set(path, { path, old, target: now(target), ...mark })
      touched[source] = true
    } else if (mark) maps[source].set(path, { path, ...mark })
    else maps[source].delete(path)
  }
  return { entries: { ro: [...maps.ro.values()], en: [...maps.en.values()] }, touched }
}
