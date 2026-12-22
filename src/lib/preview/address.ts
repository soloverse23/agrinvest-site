import { isLocale, localePath, type Locale } from '@/i18n/config'
import { financeProductPath, financeRoutePath, guidePath, questionPath } from '@/i18n/routes'
import { payloadClient } from '@/lib/content/payload'

import { canPreview, type Previewable } from './collections'
import { latestVersion } from './draft'

type Doc = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

/**
 * The parent of a credit: its published address, or, for a parent never published, the one in
 * its newest version. Both the preview link and the page use it, so the two always agree.
 */
export async function parentSlugOf(parent: unknown, locale: Locale): Promise<string | null> {
  const id = typeof parent === 'object' && parent ? (parent as { id: number }).id : parent
  if (typeof id !== 'number') return null
  const payload = await payloadClient()
  const { docs } = await payload.find({
    collection: 'finance-products',
    where: { id: { equals: id } },
    locale,
    fallbackLocale: false,
    depth: 0,
    limit: 1,
    overrideAccess: false,
  })
  return (
    text(docs[0]?.slug) ??
    text(
      (await latestVersion('finance-products', { parent: { equals: id } }, locale))?.version.slug,
    )
  )
}

/**
 * Where on the site a document's newest version is shown in one language: a path of this site,
 * or null when it has no page in that language. Built from the stored document only, never from
 * the request, so the preview cannot be sent elsewhere.
 */
export async function siteAddress(
  collection: Previewable,
  id: number,
  doc: Doc,
  locale: Locale,
): Promise<string | null> {
  if (collection === 'pages') {
    const path = text(doc.path)
    const languages = Array.isArray(doc.languages) ? doc.languages.filter(isLocale) : []
    return path?.startsWith('/') && !path.startsWith('//') && languages.includes(locale)
      ? localePath(path, locale)
      : null
  }
  const slug = text(doc.slug)
  if (!slug || !/^[a-z0-9-]+$/.test(slug) || !text(doc.title)) return null
  if (collection === 'finance-questions') return questionPath(slug, locale)
  if (collection === 'finance-products') {
    const parent = doc.parent ? await parentSlugOf(doc.parent, locale) : null
    if (doc.parent && !parent) return null
    return financeProductPath(slug, locale, parent)
  }
  if (!canPreview('guides', { ...doc, id })) return null
  if (doc.section === 'finantare') return guidePath(slug, locale)
  const about = financeRoutePath('about', locale)
  return about.endsWith(`/${slug}`) ? about : null
}
