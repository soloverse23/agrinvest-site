import { unstable_cache } from 'next/cache'

import { isLocale, localePath, locales, type Locale } from '@/i18n/config'
import { viewOf } from '@/lib/preview/draft'
import { tags } from '@/lib/revalidate'
import type { Page } from '@/payload-types'

import { payloadClient } from './payload'

/** Changes with the reviewed data (see `next.config.ts`): new pages reach the cache on deploy. */
const epoch = process.env.ENRICHMENT_EPOCH ?? 'dev'

/** Public URL of the same document in each language it is published in. */
export type Alternates = Partial<Record<Locale, string>>

type Localized<T> = Partial<Record<Locale, T>>

export type PageSummary = {
  id: number
  paths: Localized<string>
  languages: Locale[]
  updatedAt: string
  noindex: boolean
}

const languagesOf = (doc: Pick<Page, 'languages'>): Locale[] =>
  (doc.languages ?? []).filter(isLocale)

/** Public URLs for every language the page is published in. */
export function alternatesOf(summary: Pick<PageSummary, 'paths' | 'languages'>): Alternates {
  const out: Alternates = {}
  for (const l of summary.languages) {
    const path = summary.paths[l]
    if (path) out[l] = localePath(path, l)
  }
  return out
}

/** Every published page with its paths in all locales (sitemaps, static params, llms.txt). */
export const listPages = unstable_cache(
  async (): Promise<PageSummary[]> => {
    const payload = await payloadClient()
    const { docs } = await payload.find({
      collection: 'pages',
      locale: 'all',
      depth: 0,
      limit: 1000,
      pagination: false,
      overrideAccess: false,
      select: { path: true, languages: true, updatedAt: true, seo: { noindex: true } },
    })
    return docs.map((doc) => ({
      id: doc.id,
      paths: doc.path as unknown as Localized<string>,
      languages: languagesOf(doc),
      updatedAt: doc.updatedAt,
      noindex: Boolean(doc.seo?.noindex),
    }))
  },
  [`pages:list:${epoch}`],
  { tags: [tags.pages] },
)

/** Published pages only: a draft is read only by `src/lib/preview/draft.ts`. */
async function findPage(path: string, locale: Locale): Promise<Page | null> {
  const payload = await payloadClient()
  const { docs } = await payload.find({
    collection: 'pages',
    where: { path: { equals: path } },
    locale,
    depth: 2,
    limit: 1,
    overrideAccess: false,
  })
  const doc = docs[0]
  return doc && languagesOf(doc).includes(locale) ? doc : null
}

const findPublishedPage = unstable_cache(findPage, [`pages:by-path:${epoch}`], {
  tags: [tags.pages],
})

/** A page's public addresses; one never published has only the address being shown. */
async function alternatesFor(id: number, path: string, locale: Locale): Promise<Alternates> {
  const summary = (await listPages()).find((p) => p.id === id)
  return { ...(summary ? alternatesOf(summary) : {}), [locale]: localePath(path, locale) }
}

/** The published page at a locale-relative path (`/depozitare/uscare`), or null. */
export async function getPage(
  path: string,
  locale: Locale,
): Promise<{ page: Page; alternates: Alternates } | null> {
  const page = await findPublishedPage(path, locale)
  if (!page) return null
  return { page, alternates: await alternatesFor(page.id, path, locale) }
}

/**
 * The page a route shows: for a staff account previewing it, the saved draft; for everyone
 * else the published page. `preview` is set only in the first case or when such an account
 * views a page with no pending draft.
 */
export async function getPageForView(
  path: string,
  locale: Locale,
): Promise<{
  page: Page
  alternates: Alternates
  preview?: { id: number; draft: boolean }
} | null> {
  const { doc, preview } = await viewOf<Page>(
    'pages',
    { 'version.path': { equals: path } },
    locale,
    () => findPublishedPage(path, locale),
  )
  if (!doc || (preview?.draft && !languagesOf(doc).includes(locale))) return null
  return { page: doc, alternates: await alternatesFor(doc.id, path, locale), preview }
}

/** Static params for the catch-all route: every published page in every language it has. */
export async function pageParams(): Promise<{ locale: Locale; path: string[] }[]> {
  const pages = await listPages()
  return pages.flatMap((p) =>
    locales
      .filter((l) => p.languages.includes(l) && p.paths[l])
      .map((l) => ({ locale: l, path: (p.paths[l] as string).split('/').filter(Boolean) })),
  )
}

/** Breadcrumb trail from the populated parent chain (depth 2 covers the IA's nesting). */
export function trailOf(page: Page, locale: Locale): { name: string; url: string }[] {
  const chain: { title: string; path?: string | null }[] = []
  let node: Page | number | null | undefined = page
  while (node && typeof node === 'object') {
    chain.unshift({ title: node.title, path: node.path })
    node = node.parent
  }
  return chain
    .filter((n) => n.path && n.path !== '/')
    .map((n) => ({ name: n.title, url: localePath(n.path as string, locale) }))
}
