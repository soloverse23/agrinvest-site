/**
 * The pieces of one field: what is compared, what is sent, and how the translated field is put
 * together. One piece is one paragraph, heading, list item, table cell or plain text value.
 */
import type { Field } from 'payload'

import { mapValue } from './fields'
import { rebuild, type MapLink, type Node, type Run } from './lexical'
import { hashOf } from './value'

export type Piece = {
  /** Text with inline tags. */
  text: string
  /** Equal for the same text with the same formats and link addresses. */
  key: string
  /** Set for rich text. */
  run?: Run
}

const tagKey = (n: Node) => [
  n.type,
  n.format ?? 0,
  n.style ?? '',
  (n.fields as { url?: string } | undefined)?.url ?? '',
]

const richPiece = (run: Run): Piece => ({
  text: run.text,
  key: JSON.stringify([run.text, run.tags.map(tagKey)]),
  run,
})

const plainPiece = (text: string): Piece => ({ text, key: JSON.stringify([text, []]) })

export function piecesOf(field: Field, value: unknown): Piece[] {
  const out: Piece[] = []
  mapValue(field, value, undefined, {
    plain: (text) => {
      out.push(plainPiece(text))
      return text
    },
    rich: (run) => {
      out.push(richPiece(run))
      return run.nodes
    },
  })
  return out
}

/** The text of a value as one string to compare. Formatting of the blocks does not count. */
export const signature = (field: Field, value: unknown): string =>
  hashOf(piecesOf(field, value).map((p) => p.key))

/** The structure of a value without its text: two languages with the same one line up. */
function shapeOf(field: Field, value: unknown): string {
  const marked = mapValue(field, value, undefined, {
    plain: () => '#',
    rich: () => [{ type: '#' }],
  })
  const bare = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(bare)
    if (v && typeof v === 'object') {
      const node = v as Node & { root?: Node }
      if (node.root) return bare(node.root)
      if (node.type) return node.children ? [node.type, node.children.map(bare)] : node.type
      return Object.fromEntries(
        Object.entries(node)
          .filter(([k]) => k !== 'id')
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, x === '#' || (x && typeof x === 'object') ? bare(x) : '_']),
      )
    }
    return v === '#' ? '#' : '_'
  }
  return JSON.stringify([piecesOf(field, value).length, bare(marked ?? null)])
}

/** For each new index, the old index of the same piece (longest common subsequence). */
function matches(old: string[], next: string[]): (number | undefined)[] {
  const table = Array.from({ length: old.length + 1 }, () =>
    new Array<number>(next.length + 1).fill(0),
  )
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = next.length - 1; j >= 0; j--)
      table[i][j] =
        old[i] === next[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  const out = new Array<number | undefined>(next.length)
  for (let i = 0, j = 0; i < old.length && j < next.length;) {
    if (old[i] === next[j]) out[j++] = i++
    else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  return out
}

export type Planned = {
  source: Piece
  /** The current text of the other language, kept as it is. */
  keep?: Piece
  previousSource: string | null
  current: string | null
}

/**
 * What happens to each piece of the new source. When the old source and the current translation
 * have the same structure, pieces that did not change keep their translation; otherwise the
 * whole field is translated.
 */
export function planPieces(
  field: Field,
  old: unknown,
  source: unknown,
  target: unknown,
): Planned[] {
  const before = piecesOf(field, old)
  const now = piecesOf(field, source)
  const other = piecesOf(field, target)
  if (shapeOf(field, old) !== shapeOf(field, target)) {
    const aligned = before.length === now.length && other.length === now.length
    return now.map((piece, i) => ({
      source: piece,
      previousSource: before.length === now.length ? before[i].text : null,
      current: aligned ? other[i].text : null,
    }))
  }
  const same = matches(
    before.map((p) => p.key),
    now.map((p) => p.key),
  )
  // Changed pieces pair up with the old ones between the same two unchanged neighbours.
  const paired = new Array<number | undefined>(now.length)
  for (let from = 0, oldFrom = 0; from < now.length;) {
    if (same[from] !== undefined) {
      oldFrom = same[from]! + 1
      from++
      continue
    }
    let to = from
    while (to < now.length && same[to] === undefined) to++
    const oldTo = to < now.length ? same[to]! : before.length
    if (oldTo - oldFrom === to - from)
      for (let k = 0; from + k < to; k++) paired[from + k] = oldFrom + k
    from = to
  }
  return now.map((piece, i) => {
    const kept = same[i]
    if (kept !== undefined)
      return {
        source: piece,
        keep: other[kept],
        previousSource: before[kept].text,
        current: other[kept].text,
      }
    const j = paired[i]
    return {
      source: piece,
      previousSource: j === undefined ? null : before[j].text,
      current: j === undefined ? null : other[j].text,
    }
  })
}

/**
 * The translated field: the structure of the new source, kept pieces as they are now, the others
 * from `translated` (one string per piece without `keep`, in order). Throws `TagError`.
 */
export function buildValue(
  field: Field,
  source: unknown,
  target: unknown,
  plan: Planned[],
  translated: string[],
  mapLink: MapLink,
): unknown {
  let at = 0
  let next = 0
  return mapValue(field, source, target, {
    plain: () => {
      const piece = plan[at++]
      return piece.keep ? piece.keep.text : translated[next++]
    },
    rich: (run) => {
      const piece = plan[at++]
      return piece.keep?.run ? piece.keep.run.nodes : rebuild(translated[next++], run, mapLink)
    },
  })
}
