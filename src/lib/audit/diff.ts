/**
 * What changed between two versions of a document, as short lines an admin can read: the field
 * path, and the old and new text where it is plain text. Lists and blocks only say that they
 * changed (the full comparison is on the document's Versions tab). Secrets never leave here.
 */
export type Change = { field: string; before?: string | null; after?: string | null; list?: true }

/** Never compared or stored: bookkeeping, and the account secrets. */
const SKIP = new Set([
  'id',
  'createdAt',
  'updatedAt',
  '_status',
  'hash',
  'salt',
  'password',
  'sessions',
  'resetPasswordToken',
  'resetPasswordExpiration',
  'loginAttempts',
  'lockUntil',
  '_verified',
  '_verificationToken',
  'apiKey',
  'apiKeyIndex',
])

const MAX_TEXT = 240
const MAX_CHANGES = 40
const MAX_DEPTH = 6
/** Inside blocks and groups: ids and names the editor never sees. */
const NOISE = new Set(['id', 'blockName'])

type Leaf = { text: string | null } | { list: string }

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The words of a Lexical rich text value, paragraphs joined by a space. */
export function plainText(value: unknown): string {
  const parts: string[] = []
  const walk = (node: unknown) => {
    if (!isObject(node)) return
    if (typeof node.text === 'string') parts.push(node.text)
    if (Array.isArray(node.children)) {
      node.children.forEach(walk)
      if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'listitem')
        parts.push(' ')
    }
  }
  walk(isObject(value) ? value.root : null)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

const isRichText = (v: unknown) => isObject(v) && isObject(v.root) && 'children' in v.root
/** A related document filled in by depth > 0: compare it by its id. */
const isPopulated = (v: Record<string, unknown>) =>
  'id' in v && ('createdAt' in v || 'updatedAt' in v)

function leaves(value: unknown, path: string, out: Map<string, Leaf>, depth: number) {
  if (value === undefined) return
  if (value === null || typeof value !== 'object') {
    out.set(path, { text: value === null || value === '' ? null : String(value) })
    return
  }
  if (Array.isArray(value)) {
    // Blocks and arrays: compare item by item (numbered from 1), so a text inside a block shows.
    if (depth < MAX_DEPTH && value.length && value.every((x) => isObject(x) && !isPopulated(x))) {
      value.forEach((item, i) => leaves(item, `${path}.${i + 1}`, out, depth + 1))
      return
    }
    const ids = value.map((x) => (isObject(x) && isPopulated(x) ? x.id : x))
    out.set(path, { list: JSON.stringify(ids) })
    return
  }
  if (isRichText(value)) {
    out.set(path, { text: plainText(value) || null })
    return
  }
  if (depth > 0 && isPopulated(value as Record<string, unknown>)) {
    out.set(path, { text: String((value as { id: unknown }).id) })
    return
  }
  if (depth >= MAX_DEPTH) {
    out.set(path, { list: JSON.stringify(value) })
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (depth === 0 ? SKIP.has(key) : NOISE.has(key)) continue
    leaves(child, path ? `${path}.${key}` : key, out, depth + 1)
  }
}

/**
 * Cuts two long texts to the part where they differ, so a change at the end of a long paragraph
 * still shows.
 */
export function around(
  before: string | null,
  after: string | null,
): [string | null, string | null] {
  if (before === null || after === null || Math.max(before.length, after.length) <= MAX_TEXT)
    return [cut(before, 0), cut(after, 0)]
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  const from = Math.max(0, start - 60)
  return [cut(before, from), cut(after, from)]
}

function cut(text: string | null, from: number): string | null {
  if (text === null) return null
  const piece = text.slice(from, from + MAX_TEXT)
  return `${from > 0 ? '…' : ''}${piece}${from + MAX_TEXT < text.length ? '…' : ''}`
}

/** The changed fields of `after` against `before` (either may be missing). */
export function diff(before: unknown, after: unknown): Change[] {
  const a = new Map<string, Leaf>()
  const b = new Map<string, Leaf>()
  leaves(before ?? {}, '', a, 0)
  leaves(after ?? {}, '', b, 0)
  const changes: Change[] = []
  for (const field of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(field)
    const y = b.get(field)
    if (JSON.stringify(x ?? null) === JSON.stringify(y ?? null)) continue
    // A field that went from missing to empty is not a change anyone made.
    const empty = (l?: Leaf) =>
      !l || ('text' in l && l.text === null) || ('list' in l && l.list === '[]')
    if (empty(x) && empty(y)) continue
    if ((x && 'list' in x) || (y && 'list' in y)) changes.push({ field, list: true })
    else {
      const [from, to] = around(x && 'text' in x ? x.text : null, y && 'text' in y ? y.text : null)
      changes.push({ field, before: from, after: to })
    }
    if (changes.length >= MAX_CHANGES) break
  }
  return changes
}
