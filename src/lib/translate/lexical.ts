/**
 * Rich text as runs and back. A run is the text of one block (paragraph, heading, list item,
 * table cell). Inside it, anything that is not plain text becomes a numbered tag: `<1>bold or
 * link</1>`, `<2/>` for a line break. The translator moves the tags with the words; the run is
 * then rebuilt from the source nodes, so structure, formats and links stay.
 */
export type Node = Record<string, unknown> & { type?: string; children?: Node[]; text?: string }

export type MapLink = (url: string) => string

export type Run = { text: string; tags: Node[]; nodes: Node[] }

const inlineTypes = new Set(['text', 'linebreak', 'tab', 'link', 'autolink', 'inlineBlock'])
const linkTypes = new Set(['link', 'autolink'])

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const unescape = (s: string) => s.replaceAll('&lt;', '<').replaceAll('&amp;', '&')

const plain = (n: Node) => n.type === 'text' && !n.format && !n.style

function serialize(nodes: Node[], tags: Node[]): string {
  return nodes
    .map((n) => {
      if (plain(n)) return escape(String(n.text ?? ''))
      const number = tags.push(n)
      if (n.type === 'text') return `<${number}>${escape(String(n.text ?? ''))}</${number}>`
      if (linkTypes.has(n.type ?? ''))
        return `<${number}>${serialize(n.children ?? [], tags)}</${number}>`
      return `<${number}/>`
    })
    .join('')
}

export class TagError extends Error {}

const textNode = (template: Node | undefined, text: string): Node => ({
  detail: 0,
  format: 0,
  mode: 'normal',
  style: '',
  version: 1,
  ...template,
  type: 'text',
  text,
})

/** The nodes of a translated run, built from the tags of its source run. */
export function rebuild(target: string, source: Run, mapLink: MapLink): Node[] {
  const { tags } = source
  const base = source.nodes.find(plain)
  const used = new Set<number>()
  const root: Node[] = []
  const stack: { number: number; children: Node[] }[] = []
  const top = () => stack.at(-1)?.children ?? root
  for (const part of target.split(/(<\/?\d+\/?>)/)) {
    if (!part) continue
    const tag = /^<(\/?)(\d+)(\/?)>$/.exec(part)
    if (!tag) {
      top().push(textNode(base, unescape(part)))
      continue
    }
    const [, closing, digits, self] = tag
    const number = Number(digits)
    const template = tags[number - 1]
    if (!template) throw new TagError(`unknown tag ${part}`)
    if (closing) {
      const open = stack.pop()
      if (open?.number !== number) throw new TagError(`tags cross at ${part}`)
      if (template.type === 'text') {
        if (open.children.some((c) => !plain(c) && c.format !== base?.format))
          throw new TagError(`a tag inside formatted text ${part}`)
        top().push(textNode(template, open.children.map((c) => c.text ?? '').join('')))
      } else {
        const fields = template.fields as { url?: string } | undefined
        top().push({
          ...template,
          children: open.children,
          ...(fields?.url ? { fields: { ...fields, url: mapLink(fields.url) } } : {}),
        })
      }
      continue
    }
    if (used.has(number)) throw new TagError(`tag used twice ${part}`)
    used.add(number)
    const paired = template.type === 'text' || linkTypes.has(template.type ?? '')
    if (paired === Boolean(self)) throw new TagError(`wrong tag form ${part}`)
    if (self) top().push(template)
    else stack.push({ number, children: [] })
  }
  if (stack.length || used.size !== tags.length) throw new TagError('a tag is missing')
  return root
}

/** A run with no letters and no digits (spaces, punctuation) needs no translation. */
export const needsTranslation = (text: string): boolean =>
  /[\p{L}\p{N}]/u.test(text.replace(/<\/?\d+\/?>|&lt;|&amp;/g, ''))

function mapNode(node: Node, map: (run: Run) => Node[]): Node {
  if (!node.children) return node
  const out: Node[] = []
  let nodes: Node[] = []
  const flush = () => {
    if (!nodes.length) return
    const tags: Node[] = []
    const text = serialize(nodes, tags)
    out.push(...(needsTranslation(text) ? map({ text, tags, nodes }) : nodes))
    nodes = []
  }
  for (const child of node.children) {
    if (inlineTypes.has(child.type ?? '')) nodes.push(child)
    else {
      flush()
      out.push(mapNode(child, map))
    }
  }
  flush()
  return { ...node, children: out }
}

/** A copy of the rich text with the nodes of every run replaced by `map(run)`. */
export function mapRichText(value: unknown, map: (run: Run) => Node[]): unknown {
  const root = (value as { root?: Node } | null | undefined)?.root
  if (!root) return value
  return { ...(value as object), root: mapNode(root, map) }
}
