import type { CollectionConfig } from 'payload'

import { publishedOrStaff } from '@/access'
import { seo, slug } from '@/fields'
import { factKeyHint, fileKey, financeGroup, review, sources } from '@/fields/finance'
import { enrichmentLedger } from '@/fields/shop'
import { adminForm } from '@/fields/staff'
import { questionTopicLabels, questionTopics } from '@/lib/finance/topics'
import { canPreview, previewHref } from '@/lib/preview/collections'
import { revalidate, tags } from '@/lib/revalidate'
import { adminOnly, creators, editors, hiddenUnlessOwner } from '@/access/departments'

const label = (ro: string, en: string) => ({ ro, en })

/**
 * One farmer question, one page: `/finantare/intrebari/{slug}` (Phase 7g). The page answers
 * directly, says what decides the answer for a given farm (terms differ from farm to farm),
 * and hands over to the matching credit and a consultant. Facts about Agrinvest are written
 * as `{{KEY}}`, so they stay marked until confirmed.
 */
export const FinanceQuestions: CollectionConfig = {
  slug: 'finance-questions',
  labels: {
    singular: label('Întrebare', 'Question'),
    plural: label('Întrebări de finanțare', 'Finance questions'),
  },
  admin: {
    hidden: hiddenUnlessOwner('finance-questions'),
    group: financeGroup,
    useAsTitle: 'title',
    defaultColumns: ['title', 'product', 'review.legalStatus', '_status', 'updatedAt'],
    listSearchableFields: ['title', 'answer'],
    description: factKeyHint,
    preview: (doc, { locale }) =>
      canPreview('finance-questions', doc)
        ? previewHref('finance-questions', doc.id, locale)
        : null,
    components: { edit: { PreviewButton: '@/components/admin/panel/PreviewLink#PreviewLink' } },
  },
  access: {
    read: publishedOrStaff,
    create: creators('finance-questions'),
    update: editors('finance-questions'),
    delete: adminOnly,
  },
  versions: { drafts: true, maxPerDoc: 20 },
  hooks: {
    afterChange: [() => revalidate(tags.finance)],
    afterDelete: [() => revalidate(tags.finance)],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      localized: true,
      required: true,
      label: label('Întrebarea', 'Question'),
      admin: {
        description: label(
          'Așa cum ar întreba un fermier.',
          'As a farmer would type it into a search box or an assistant.',
        ),
      },
    },
    fileKey,
    slug('title', true),
    // Shown while empty: Payload does not check a hidden field, and the page needs this one.
    adminForm(
      {
        name: 'topic',
        type: 'select',
        required: true,
        options: questionTopics.map((value) => ({ value, label: questionTopicLabels[value] })),
        admin: { position: 'sidebar' },
      },
      (data) => Boolean(data?.topic),
    ),
    adminForm({
      name: 'order',
      type: 'number',
      defaultValue: 100,
      admin: { position: 'sidebar', description: 'Position inside its topic and on the hub.' },
    }),
    adminForm({
      name: 'popular',
      type: 'checkbox',
      defaultValue: false,
      label: label('Pe pagina Finanțare', 'On the finance hub'),
      admin: { position: 'sidebar' },
    }),
    {
      name: 'answer',
      type: 'textarea',
      localized: true,
      required: true,
      label: label('Răspunsul pe scurt', 'Short answer'),
      admin: {
        description: label(
          'Două-trei propoziții care răspund clar și singure. Codurile dintre acolade se completează automat: nu le modificați.',
          'Two or three sentences that answer on their own. Codes in braces are filled in automatically: do not change them.',
        ),
      },
    },
    {
      name: 'factors',
      type: 'array',
      localized: true,
      minRows: 2,
      label: label('Ce contează în cazul dumneavoastră', 'What matters in your case'),
      labels: { singular: label('Rând', 'Line'), plural: label('Rânduri', 'Lines') },
      admin: {
        description: label(
          'Ce schimbă răspunsul de la o fermă la alta. Cel puțin două rânduri.',
          'What changes the answer from one farm to another. At least two lines.',
        ),
      },
      fields: [{ name: 'text', type: 'text', required: true, label: label('Text', 'Text') }],
    },
    {
      name: 'practice',
      type: 'richText',
      localized: true,
      label: label('Ce înseamnă în practică', 'What it means in practice'),
      admin: {
        description: label(
          'Opțional: un exemplu sau un tabel scurt, doar dacă există surse.',
          'Optional: an example or a short table, only when sources allow.',
        ),
      },
    },
    // Shown while empty: Payload does not check a hidden field, and the page needs this one.
    adminForm(
      {
        name: 'product',
        type: 'relationship',
        relationTo: 'finance-products',
        required: true,
        label: label('Creditul potrivit', 'Matching credit'),
      },
      (data) => Boolean(data?.product),
    ),
    adminForm({
      name: 'guide',
      type: 'relationship',
      relationTo: 'guides',
      label: label('Ghidul din bibliotecă', 'Library guide'),
      filterOptions: { section: { equals: 'finantare' } },
    }),
    adminForm({
      name: 'related',
      type: 'relationship',
      relationTo: 'finance-questions',
      hasMany: true,
      label: label('Întrebări înrudite', 'Related questions'),
      filterOptions: ({ id }) => (id ? { id: { not_equals: id } } : true),
    }),
    sources,
    adminForm(seo),
    review,
    enrichmentLedger,
  ],
}
