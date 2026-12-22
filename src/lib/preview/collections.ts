import type { Locale } from '@/i18n/config'

/**
 * The sections with "Previzualizare": their site page can show a saved draft. Every other
 * section with drafts is edited as before, without a preview.
 */
export const previewable = ['pages', 'finance-products', 'finance-questions', 'guides'] as const
export type Previewable = (typeof previewable)[number]

export const isPreviewable = (slug: unknown): slug is Previewable =>
  (previewable as readonly unknown[]).includes(slug)

/** Of the guides, only the finance texts: the guides and the page about the IFN. */
export function canPreview(slug: string, doc: Record<string, unknown>): boolean {
  if (!isPreviewable(slug) || !doc.id) return false
  if (slug !== 'guides') return true
  if (doc.section === 'finantare') return true
  // The Romanian and English addresses of "about the IFN" (`financeRoutes.about`).
  return doc.section === 'pagina-finantare' && ['despre-ifn', 'about-ifn'].includes(`${doc.slug}`)
}

/** The panel's link: the server looks up the page's address from the document itself. */
export const previewHref = (slug: Previewable, id: unknown, locale: Locale | string = 'ro') =>
  `/next/preview?collection=${slug}&id=${encodeURIComponent(String(id))}&locale=${locale === 'en' ? 'en' : 'ro'}`
