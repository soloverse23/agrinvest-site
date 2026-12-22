import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { ArrowRightIcon } from '@ds/icons/icons'
import { ReviewNote, SourceList } from '@ds/patterns/Finance'
import {
  ConsultantBand,
  ConsultantButton,
  CreditCards,
  QuestionLinks,
} from '@ds/patterns/FinanceGuide'
import { Toc } from '@ds/patterns/Sections'
import { schemaFaq } from '@/components/FactText'
import { FinanceConsultant } from '@/components/FinanceConsultant'
import { FinanceNav } from '@/components/FinanceNav'
import { JsonLd } from '@/components/JsonLd'
import { PreviewBar } from '@/components/PreviewBar'
import { Faq, PageTitle } from '@/components/PageParts'
import { headingsOf, Prose } from '@/components/RenderBlocks'
import { SiteShell } from '@/components/SiteShell'
import type { Locale } from '@/i18n/config'
import { financeUi } from '@/i18n/finance'
import { financeGuideUi } from '@/i18n/finance-guide'
import {
  financePath,
  financeProductPath,
  financeRoutePath,
  guidePath,
  questionPath,
} from '@/i18n/routes'
import { ui } from '@/i18n/ui'
import { getFigures, getSeoDefaults } from '@/lib/content/globals'
import { guideAlternates, listGuides, listQuestions } from '@/lib/content/finance'
import { needOfProduct } from '@/lib/finance/needs'
import { formatDate } from '@/lib/format'
import { article, breadcrumbs, definedTermSet, faqPage } from '@/lib/schema'
import { guideForView } from '@/lib/preview/finance'
import { buildMetadata } from '@/lib/seo/metadata'
import type { Guide, Person } from '@/payload-types'

/** One guide: `/finantare/ghiduri/{slug}`, `/en/financing/guides/{slug}`. */
export const guideParams = async (locale: Locale) =>
  (await listGuides(locale)).map((g) => ({ slug: g.slug }))

export async function guideMetadata(locale: Locale, slug: string): Promise<Metadata> {
  const { doc: guide, preview } = await guideForView(slug, locale)
  if (!guide) return {}
  const seo = await getSeoDefaults(locale)
  return buildMetadata({
    locale,
    title: guide.title,
    seoTitle: guide.seo?.title,
    titleTemplate: seo.titleTemplate,
    siteName: seo.siteName,
    description: guide.seo?.description || guide.summary,
    image: guide.seo?.image ?? seo.ogImage,
    noindex: Boolean(preview) || guide.seo?.noindex,
    alternates: await guideAlternates(guide.id),
  })
}

const named = (p: Guide['author']) => (typeof p === 'object' ? (p as Person | null) : null)
const guidesOf = (list: Guide['relatedGuides']) =>
  (list ?? []).flatMap((g) => (typeof g === 'object' ? [g] : []))

export async function GuidePage({ locale, slug }: { locale: Locale; slug: string }) {
  const { doc: guide, preview } = await guideForView(slug, locale)
  if (!guide) notFound()
  const t = financeUi[locale]
  const g = financeGuideUi[locale]
  const [figures, questions] = await Promise.all([getFigures(locale), listQuestions(locale)])
  const url = guidePath(guide.slug as string, locale)
  const crumbs = [
    { name: t.section, url: financePath(locale) },
    { name: g.nav.library, url: financeRoutePath('guides', locale) },
    { name: guide.title, url },
  ]
  // The short answers on this guide's subject: questions whose library guide this is.
  const asked = questions.filter((q) => q.guide === guide.id).slice(0, 6)
  const author = named(guide.author)
  const reviewer = named(guide.reviewer)
  const related = guidesOf(guide.relatedGuides)
  const products = (guide.relatedProducts ?? []).flatMap((p) => (typeof p === 'object' ? [p] : []))
  const need = needOfProduct(products[0]?.key)
  const apply = financeRoutePath('apply', locale)
  const headings = headingsOf(guide.body)
  const terms = guide.terms ?? []
  const faq = schemaFaq(guide.faq, figures)
  const sources = guide.sources ?? []

  const published = await guideAlternates(guide.id)
  const alternates = preview?.draft ? { ...published, [locale]: url } : published

  return (
    <SiteShell locale={locale} alternates={alternates}>
      <JsonLd
        data={[
          article({
            url,
            headline: guide.title,
            description: guide.summary,
            locale,
            dateModified: guide.updatedAt,
            datePublished: guide.createdAt,
            authorName: author?.name,
            citations: sources.map((s) => s.url),
          }),
          breadcrumbs(locale, ui[locale].home, crumbs),
          ...(faq.length ? [faqPage(faq)] : []),
          ...(terms.length ? [definedTermSet({ url, name: guide.title, locale, terms })] : []),
        ]}
      />
      <PageTitle
        locale={locale}
        title={guide.title}
        summary={guide.summary}
        updatedAt={guide.updatedAt}
        crumbs={crumbs}
        kicker={t.guides}
      />
      <FinanceNav locale={locale} current="library" need={need} />
      <div className="mx-auto mt-12 grid max-w-page gap-10 px-4 md:mt-16 md:px-8 lg:grid-cols-12">
        <aside className="lg:col-span-3 lg:row-start-1">
          <div className="grid gap-6 lg:sticky lg:top-(--site-header-offset)">
            <Toc label={t.contents} items={headings} />
            {(author || reviewer) && (
              <dl className="grid gap-2 text-small">
                {author && (
                  <div>
                    <dt className="text-subtle">{t.writtenBy}</dt>
                    <dd className="text-ink">{author.name}</dd>
                  </div>
                )}
                {reviewer && (
                  <div>
                    <dt className="text-subtle">{t.reviewedBy}</dt>
                    <dd className="text-ink">{reviewer.name}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </aside>
        <div className="grid min-w-0 gap-10 lg:col-span-8 lg:col-start-5">
          <ReviewNote title={t.guideNote.title}>{t.guideNote.body}</ReviewNote>
          <Prose data={guide.body} ctx={{ figures, locale }} />
          {terms.length > 0 && (
            <dl className="grid max-w-text gap-5 border-t border-line pt-8">
              {terms.map((term) => (
                <div key={term.term} className="grid gap-1">
                  <dt className="font-semibold text-ink">{term.term}</dt>
                  <dd className="text-muted">{term.definition}</dd>
                </div>
              ))}
            </dl>
          )}
          <SourceList
            title={t.sources}
            lead={t.sourcesLead}
            retrieved={t.retrieved}
            items={sources.map((s) => ({
              title: s.title,
              url: s.url,
              date: formatDate(new Date(s.retrieved), locale),
            }))}
          />
        </div>
      </div>
      <Faq locale={locale} items={guide.faq} />
      <div className="mx-auto mt-16 grid max-w-page gap-14 px-4 md:mt-20 md:px-8">
        {asked.length > 0 && (
          <section className="grid gap-4" aria-labelledby="pe-scurt">
            <h2 id="pe-scurt" className="text-h3 font-semibold">
              {g.question.related}
            </h2>
            <QuestionLinks
              variant="cards"
              items={asked.map((q) => ({ href: questionPath(q.slug, locale), title: q.title }))}
            />
          </section>
        )}
        {products.length > 0 && (
          <section className="grid gap-4" aria-labelledby="solutii">
            <h2 id="solutii" className="text-h3 font-semibold">
              {t.relatedProducts}
            </h2>
            <CreditCards
              items={products.map((p) => ({
                href: financeProductPath(
                  p.slug as string,
                  locale,
                  typeof p.parent === 'object' ? p.parent?.slug : null,
                ),
                title: p.title,
              }))}
            />
          </section>
        )}
        {related.length > 0 && (
          <section className="grid gap-4" aria-labelledby="citeste">
            <h2 id="citeste" className="text-h3 font-semibold">
              {t.related}
            </h2>
            <CreditCards
              items={related.map((r) => ({
                href: guidePath(r.slug as string, locale),
                title: r.title,
              }))}
            />
          </section>
        )}
        <ConsultantBand
          kicker={g.credit.kicker}
          title={g.question.bandTitle}
          body={g.question.bandBody}
          action={
            <ConsultantButton href={apply} need={need} variant="lime" icon={<ArrowRightIcon />}>
              {g.consultant}
            </ConsultantButton>
          }
          secondary={{ href: financeRoutePath('guides', locale), label: g.hub.libraryAll }}
        />
      </div>
      <FinanceConsultant locale={locale} sourcePath={url} need={need} />
      {preview && <PreviewBar locale={locale} collection="guides" {...preview} />}
    </SiteShell>
  )
}
