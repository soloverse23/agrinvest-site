import { createHash } from 'node:crypto'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** A rich text value with nothing in it (the editor keeps one empty paragraph). */
function emptyRichText(value: Obj): boolean {
  const root = value.root as { children?: { type?: string; children?: unknown[] }[] } | undefined
  return (
    Boolean(root) &&
    (root?.children ?? []).every((n) => n.type === 'paragraph' && !n.children?.length)
  )
}

/** The same text gives the same result: row ids and empty values are left out. */
export function normalize(value: unknown, drop: ReadonlySet<string> = new Set(['id'])): unknown {
  if (value === null || value === undefined || value === '') return undefined
  if (Array.isArray(value)) {
    const list = value.map((v) => normalize(v, drop) ?? null)
    return list.length ? list : undefined
  }
  if (value instanceof Date) return value.toISOString()
  if (isObj(value)) {
    if (emptyRichText(value)) return undefined
    const out: Obj = {}
    for (const key of Object.keys(value).sort()) {
      if (drop.has(key)) continue
      const v = normalize(value[key], drop)
      if (v !== undefined) out[key] = v
    }
    return Object.keys(out).length ? out : undefined
  }
  return value
}

export const isEmpty = (value: unknown): boolean => normalize(value) === undefined

export const hashOf = (value: unknown): string =>
  createHash('sha1')
    .update(JSON.stringify(normalize(value) ?? null))
    .digest('hex')

/** Fields every save changes, so they say nothing about what a person wrote. */
const bookkeeping = new Set([
  'id',
  'createdAt',
  'updatedAt',
  '_status',
  'generateSlug',
  'enrichment',
])

/** True if the newest version holds something the published document does not. */
export const differs = (published: unknown, latest: unknown): boolean =>
  JSON.stringify(normalize(published, bookkeeping)) !==
  JSON.stringify(normalize(latest, bookkeeping))
