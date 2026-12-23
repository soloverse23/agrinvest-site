/**
 * Finds the translatable text of a document from the Payload field config, so a new field is
 * picked up without code here. A "unit" is one localized field (a localized array or group is
 * one unit): it is compared, translated and written as a whole.
 */
import type { Field } from 'payload'

import { mapRichText, needsTranslation, type Node, type Run } from './lexical'
import type { Locale } from './types'

type Obj = Record<string, unknown>
/** A key, or a row of a list that is shared between the languages (by row id). */
type Segment = string | { row: string }

export type Unit = {
  /** `answer`, `seo.title`, `example.rows`, `list.#<row id>.label`. */
  path: string
  segments: Segment[]
  field: Field
}

type Named = Field & { name?: string; localized?: boolean; fields?: Field[] }
type Block = { slug: string; fields: Field[] }

/** Addresses, never translated once they exist. */
const addresses = new Set(['slug', 'generateSlug'])

/** Presentational wrappers (row, collapsible, unnamed group or tab) do not nest the data. */
function dataFields(fields: readonly Field[]): Named[] {
  return fields.flatMap((field) => {
    if (field.type === 'tabs')
      return field.tabs.flatMap((tab) => {
        const named = tab as unknown as Named
        return named.name
          ? [{ ...named, type: 'group' } as unknown as Named]
          : dataFields(tab.fields)
      })
    const f = field as Named
    if (!f.name) return f.fields ? dataFields(f.fields) : []
    return [f]
  })
}

const holdsText = (type: string) => type === 'text' || type === 'textarea' || type === 'richText'

function containsText(field: Named): boolean {
  if (addresses.has(field.name ?? '')) return false
  if (holdsText(field.type)) return true
  if (field.type === 'blocks')
    return (field.blocks as Block[]).some((b) => dataFields(b.fields).some(containsText))
  return dataFields(field.fields ?? []).some(containsText)
}

const isRecord = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/**
 * The units of a document. `doc` is only needed for lists shared between the languages whose
 * rows hold localized text: each row has its own units.
 */
export function unitsOf(fields: readonly Field[], doc: unknown): Unit[] {
  const out: Unit[] = []
  const walk = (list: readonly Field[], data: unknown, prefix: Segment[]) => {
    for (const field of dataFields(list)) {
      const name = field.name as string
      if (addresses.has(name)) continue
      const segments = [...prefix, name]
      const value = isRecord(data) ? data[name] : undefined
      if (field.localized) {
        if (containsText(field))
          out.push({
            segments,
            field,
            path: segments.map((s) => (typeof s === 'string' ? s : `#${s.row}`)).join('.'),
          })
      } else if (field.type === 'group') walk(field.fields ?? [], value, segments)
      else if (field.type === 'array' && Array.isArray(value)) {
        for (const row of value as Obj[])
          walk(field.fields ?? [], row, [...segments, { row: String(row.id) }])
      }
    }
  }
  walk(fields, doc, [])
  return out
}

/** The unit's value in one language, from a document read with all languages. */
export function valueOf(doc: unknown, unit: Unit, locale: Locale): unknown {
  const value = dig(doc, unit.segments)
  return isRecord(value) ? value[locale] : undefined
}

export function dig(data: unknown, segments: Segment[]): unknown {
  let at = data
  for (const s of segments) {
    if (typeof s === 'string') at = isRecord(at) ? at[s] : undefined
    else at = Array.isArray(at) ? (at as Obj[]).find((r) => String(r.id) === s.row) : undefined
  }
  return at
}

/** What replaces each piece of a value: a string for plain text, nodes for rich text. */
export type Mapper = {
  plain: (text: string, field: Field) => string
  rich: (run: Run) => Node[]
}

/**
 * A copy of a unit's value with every text replaced. Choices, numbers, relations and row order
 * come from the source. Rows keep the target's own ids, never the source's: the two languages of
 * a localized list are separate rows and must not share an id.
 */
export function mapValue(field: Field, source: unknown, target: unknown, map: Mapper): unknown {
  const f = field as Named
  if (source === null || source === undefined) return source
  if (f.type === 'richText') return mapRichText(source, map.rich)
  if (f.type === 'text' || f.type === 'textarea') {
    const one = (text: string) => (needsTranslation(text) ? map.plain(text, field) : text)
    if (typeof source !== 'string')
      return Array.isArray(source) ? source.map((s) => one(String(s))) : source
    return one(source)
  }
  if (f.type === 'group') return mapObject(f.fields ?? [], source, target, map)
  if (f.type === 'array' || f.type === 'blocks') {
    const rows = (Array.isArray(target) ? target : []) as Obj[]
    return (source as Obj[]).map((row, i) => {
      const children =
        f.type === 'array'
          ? (f.fields ?? [])
          : ((f.blocks as Block[]).find((b) => b.slug === row.blockType)?.fields ?? [])
      const { id: _sourceId, ...rest } = row
      const out = mapObject(children, rest, rows[i], map) as Obj
      if (rows[i]?.id !== undefined) out.id = rows[i].id
      return out
    })
  }
  return source
}

function mapObject(
  fields: readonly Field[],
  source: unknown,
  target: unknown,
  map: Mapper,
): unknown {
  if (!isRecord(source)) return source
  const out: Obj = { ...source }
  for (const field of dataFields(fields)) {
    const name = field.name as string
    if (!(name in source) || addresses.has(name)) continue
    out[name] = mapValue(field, source[name], isRecord(target) ? target[name] : undefined, map)
  }
  return out
}
