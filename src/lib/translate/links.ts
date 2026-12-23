/**
 * An internal link points at the page in its own language (`/finantare/ghiduri/x` in Romanian,
 * `/en/financing/guides/y` in English), so a translated text needs the other address. External
 * links stay as they are.
 */
import type { CollectionSlug, Payload } from 'payload'

import { financeRoutes, sections } from '@/i18n/routes'

import type { Locale } from './types'

/** Route words by level: the section, then the page or group inside it. */
const words: Record<Locale, string>[] = [
  ...Object.values(sections).map((s) => ({ ro: s.ro.slice(1), en: s.en.slice(1) })),
  ...Object.values(financeRoutes),
  { ro: 'depozitare', en: 'storage' },
]

/** The other language's slug of a published document, or `null` if no document has it. */
export type SlugLookup = (slug: string, from: Locale, to: Locale) => Promise<string | null>

export const isInternal = (url: string): boolean => url.startsWith('/') && !url.startsWith('//')

export async function translateLink(
  url: string,
  from: Locale,
  to: Locale,
  lookup: SlugLookup,
): Promise<string | null> {
  if (!isInternal(url)) return url
  const [, path = '', suffix = ''] = /^([^?#]*)(.*)$/.exec(url) ?? []
  let parts = path.split('/').filter(Boolean)
  if (from === 'en') {
    if (parts[0] !== 'en') return url
    parts = parts.slice(1)
  } else if (parts[0] === 'en') return url
  const out: string[] = []
  for (const [i, part] of parts.entries()) {
    const word = i < 2 ? words.find((w) => w[from] === part) : undefined
    const next = word?.[to] ?? (await lookup(part, from, to))
    if (!next) return null
    out.push(next)
  }
  const prefix = to === 'en' ? ['en'] : []
  return `/${[...prefix, ...out].join('/')}${suffix}`
}

const linked: CollectionSlug[] = ['finance-products', 'finance-questions', 'guides', 'pages']

/** Reads the other language's slug from the published documents. */
export const slugLookup =
  (payload: Payload): SlugLookup =>
  async (slug, from, to) => {
    for (const collection of linked) {
      const { docs } = await payload.find({
        collection,
        where: { slug: { equals: slug } },
        locale: from,
        depth: 0,
        limit: 1,
        overrideAccess: true,
      })
      if (!docs[0]) continue
      const other = (await payload.findByID({
        collection,
        id: docs[0].id,
        locale: to,
        fallbackLocale: false,
        depth: 0,
        overrideAccess: true,
      })) as unknown as { slug?: string | null }
      return other.slug || slug
    }
    return null
  }
