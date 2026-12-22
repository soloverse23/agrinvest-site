import type { Locale } from '@/i18n/config'
import { getFinanceProduct, getGuide, getQuestion } from '@/lib/content/finance'
import type { FinanceProduct, FinanceQuestion, Guide } from '@/payload-types'

import { previewOf, viewOf, type Viewed } from './draft'

const bySlug = (slug: string) => ({ 'version.slug': { equals: slug } })

/** A credit for its page: the previewed draft, else the published one. */
export async function productForView(
  slug: string,
  locale: Locale,
): Promise<Viewed<FinanceProduct>> {
  const view = await viewOf<FinanceProduct>('finance-products', bySlug(slug), locale, () =>
    getFinanceProduct(slug, locale),
  )
  // A new child credit under a parent never published: the parent is a draft too, shown only
  // to an account that may edit it.
  if (view.preview?.draft && typeof view.doc?.parent === 'number') {
    const where = { parent: { equals: view.doc.parent } }
    const parent = await previewOf<FinanceProduct>('finance-products', where, locale)
    if (parent?.doc) view.doc.parent = parent.doc
  }
  return view
}

export const questionForView = (slug: string, locale: Locale) =>
  viewOf<FinanceQuestion>('finance-questions', bySlug(slug), locale, () =>
    getQuestion(slug, locale),
  )

export const guideForView = (
  slug: string,
  locale: Locale,
  section: 'finantare' | 'pagina-finantare' = 'finantare',
) =>
  viewOf<Guide>(
    'guides',
    { and: [bySlug(slug), { 'version.section': { equals: section } }] },
    locale,
    () => getGuide(slug, locale, section),
  )
