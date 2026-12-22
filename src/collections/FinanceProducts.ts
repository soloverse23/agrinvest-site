import { ValidationError, type CollectionConfig, type Field } from 'payload'

import { publishedOrStaff } from '@/access'
import { seoTab, slug } from '@/fields'
import { factKeyHint, fileKey, financeGroup, productReview, sources } from '@/fields/finance'
import { enrichmentLedger } from '@/fields/shop'
import { adminForm } from '@/fields/staff'
import { reservedFinanceSlugs } from '@/i18n/routes'
import {
  borrowerKinds,
  borrowerLabels,
  documentAudienceLabels,
  documentAudiences,
  guaranteeKinds,
  guaranteeLabels,
  optionsOf,
} from '@/lib/finance/options'
import { canPreview, previewHref } from '@/lib/preview/collections'
import { revalidate, tags } from '@/lib/revalidate'
import { adminOnly, creators, editors, hiddenUnlessOwner } from '@/access/departments'

const label = (ro: string, en: string) => ({ ro, en })

/** A list in form data: its rows or values, or the row count 0 when there are none. */
const isEmpty = (value: unknown) => (Array.isArray(value) ? value.length === 0 : !value)

/** A fixed section of the page. Required, so a page cannot be published with one missing. */
const section = (
  name: string,
  ro: string,
  en: string,
  description?: { ro: string; en: string },
): Field => ({
  name,
  type: 'richText',
  localized: true,
  required: true,
  label: label(ro, en),
  admin: description ? { description } : undefined,
})

/**
 * Credit products of Agrinvest Credit IFN: `/finantare/{slug}`, and one level deeper for the
 * investment pages (`/finantare/credit-investitii/utilaje`). The sections are fields, not free
 * blocks, so every product answers the same questions and `check:finance` can measure them.
 * Facts about Agrinvest are written as `{{KEY}}`, so they stay marked until confirmed.
 */
export const FinanceProducts: CollectionConfig = {
  slug: 'finance-products',
  labels: {
    singular: label('Produs de finanțare', 'Finance product'),
    plural: label('Produse de finanțare', 'Finance products'),
  },
  admin: {
    hidden: hiddenUnlessOwner('finance-products'),
    group: financeGroup,
    useAsTitle: 'title',
    defaultColumns: ['title', 'review.legalStatus', '_status', 'updatedAt'],
    listSearchableFields: ['title', 'answer'],
    description: factKeyHint,
    preview: (doc, { locale }) =>
      canPreview('finance-products', doc) ? previewHref('finance-products', doc.id, locale) : null,
    components: { edit: { PreviewButton: '@/components/admin/panel/PreviewLink#PreviewLink' } },
  },
  access: {
    read: publishedOrStaff,
    create: creators('finance-products'),
    update: editors('finance-products'),
    delete: adminOnly,
  },
  versions: { drafts: true, maxPerDoc: 20 },
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (reservedFinanceSlugs.has(data?.slug))
          throw new ValidationError({
            collection: 'finance-products',
            errors: [{ path: 'slug', message: `"${data?.slug}" is reserved for a finance route.` }],
          })
        return data
      },
    ],
    afterChange: [() => revalidate(tags.finance)],
    afterDelete: [() => revalidate(tags.finance)],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      localized: true,
      required: true,
      label: label('Numele creditului', 'Credit name'),
    },
    fileKey,
    slug('title', true),
    adminForm({
      name: 'parent',
      type: 'relationship',
      relationTo: 'finance-products',
      admin: { position: 'sidebar', description: 'Only for the investment pages.' },
      filterOptions: ({ id }) => (id ? { id: { not_equals: id } } : true),
    }),
    adminForm({
      name: 'order',
      type: 'number',
      defaultValue: 100,
      admin: { position: 'sidebar', description: 'Position on the finance hub.' },
    }),
    {
      name: 'answer',
      type: 'textarea',
      localized: true,
      required: true,
      label: label('Răspuns direct', 'Direct answer'),
      admin: {
        description: label(
          'Două-trei propoziții de la începutul paginii: ce este și pentru cine. Codurile dintre acolade se completează automat: nu le modificați.',
          'Two or three sentences at the top: what it is, who it is for. Codes in braces are filled in automatically: do not change them.',
        ),
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: label('Conținut', 'Content'),
          fields: [
            section('fits', 'Pentru cine este', 'Who it fits'),
            section(
              'notFor',
              'Când nu este potrivit',
              'When it does not fit',
              label(
                'Limitele spuse sincer cresc încrederea și opresc cererile nepotrivite.',
                'Honest limits build trust and stop the wrong applications.',
              ),
            ),
            section('finances', 'Ce finanțează', 'What it finances'),
            section('repayment', 'Rambursarea', 'Repayment'),
            adminForm({
              name: 'harvestCalendar',
              type: 'checkbox',
              defaultValue: true,
              label: label('Arată calendarul ratelor', 'Show the instalment calendar'),
              admin: { description: 'Off where repayment does not follow the harvests.' },
            }),
            adminForm({
              name: 'showTools',
              type: 'checkbox',
              defaultValue: true,
              label: label('Arată instrumentele', 'Show the tools'),
              admin: {
                description:
                  'The worked example, the instalment calendar and the links to the simulator. Off where the page should stay plain.',
              },
            }),
            {
              name: 'example',
              type: 'group',
              label: label('Exemplu', 'Worked example'),
              admin: {
                description: label(
                  'Doar principalul, cifre rotunde; pe site apare marcat ca exemplu. La unele credite exemplul este oprit și nu apare pe pagină.',
                  'Principal only, round numbers, always labelled as an example. Some credits have the example switched off, and then it does not show.',
                ),
              },
              fields: [
                {
                  name: 'title',
                  type: 'text',
                  localized: true,
                  required: true,
                  label: label('Titlul exemplului', 'Example title'),
                },
                {
                  name: 'scenario',
                  type: 'richText',
                  localized: true,
                  required: true,
                  label: label('Situația', 'Situation'),
                },
                {
                  name: 'rows',
                  type: 'array',
                  localized: true,
                  minRows: 1,
                  label: label('Cifrele exemplului', 'Example figures'),
                  labels: { singular: label('Rând', 'Line'), plural: label('Rânduri', 'Lines') },
                  fields: [
                    {
                      type: 'row',
                      fields: [
                        {
                          name: 'label',
                          type: 'text',
                          required: true,
                          label: label('Denumire', 'Name'),
                        },
                        {
                          name: 'value',
                          type: 'text',
                          required: true,
                          label: label('Valoare', 'Value'),
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            section('risks', 'Riscuri și ce faci din timp', 'Risks, and what to do early'),
          ],
        },
        {
          label: label('Condiții', 'Terms'),
          fields: [
            adminForm(
              {
                name: 'borrowers',
                type: 'select',
                hasMany: true,
                options: optionsOf(borrowerKinds, borrowerLabels),
                label: label('Cine poate solicita', 'Who can apply'),
                admin: {
                  description: label(
                    'Ce bifați aici apare pe pagina creditului.',
                    'What you tick here shows on the credit page.',
                  ),
                },
              },
              (data) => isEmpty(data?.borrowers),
            ),
            adminForm(
              {
                name: 'guarantees',
                type: 'array',
                localized: true,
                label: label('Garanții', 'Guarantees'),
                labels: {
                  singular: label('Garanție', 'Guarantee'),
                  plural: label('Garanții', 'Guarantees'),
                },
                admin: {
                  description: label(
                    'Garanțiile se stabilesc pentru fiecare client. Ce adăugați aici apare pe pagina creditului.',
                    'Guarantees are set for each client. What you add here shows on the credit page.',
                  ),
                },
                fields: [
                  {
                    type: 'row',
                    fields: [
                      {
                        name: 'kind',
                        type: 'select',
                        required: true,
                        label: label('Tipul garanției', 'Kind of guarantee'),
                        options: optionsOf(guaranteeKinds, guaranteeLabels),
                      },
                      {
                        name: 'note',
                        type: 'text',
                        required: true,
                        label: label('Explicație', 'Note'),
                      },
                    ],
                  },
                ],
              },
              (data) => isEmpty(data?.guarantees),
            ),
            adminForm({
              name: 'documents',
              type: 'array',
              localized: true,
              label: label('Documente', 'Documents'),
              labels: {
                singular: label('Document', 'Document'),
                plural: label('Documente', 'Documents'),
              },
              admin: {
                description: label(
                  'Momentan această listă nu apare pe pagină.',
                  'This list does not show on the page at the moment.',
                ),
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'audience',
                      type: 'select',
                      required: true,
                      defaultValue: 'all',
                      label: label('Pentru cine', 'For whom'),
                      options: optionsOf(documentAudiences, documentAudienceLabels),
                    },
                    {
                      name: 'label',
                      type: 'text',
                      required: true,
                      label: label('Documentul', 'Document'),
                    },
                  ],
                },
              ],
            }),
            {
              name: 'process',
              type: 'array',
              localized: true,
              label: label('Pașii solicitării', 'Application steps'),
              labels: { singular: label('Pas', 'Step'), plural: label('Pași', 'Steps') },
              fields: [
                {
                  name: 'title',
                  type: 'text',
                  required: true,
                  label: label('Titlul pasului', 'Step title'),
                },
                {
                  name: 'body',
                  type: 'textarea',
                  required: true,
                  label: label('Explicația pasului', 'Step text'),
                },
              ],
            },
            {
              name: 'limits',
              type: 'group',
              label: label('Limite publicate', 'Published limits'),
              admin: {
                description: label(
                  'Completați doar ce permite IFN-ul să fie publicat. Suma maximă și durata sunt trimise motoarelor de căutare când cifrele sunt confirmate.',
                  'Only what the IFN allows to be published. The maximum amount and term go to search engines once the figures are confirmed.',
                ),
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'amountMin',
                      type: 'number',
                      min: 0,
                      label: label('Suma minimă (lei)', 'Minimum amount (lei)'),
                    },
                    {
                      name: 'amountMax',
                      type: 'number',
                      min: 0,
                      label: label('Suma maximă (lei)', 'Maximum amount (lei)'),
                    },
                    {
                      name: 'termMonths',
                      type: 'number',
                      min: 1,
                      label: label('Durata (luni)', 'Term (months)'),
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          // Questions about a credit are their own pages (`finance-questions`, Phase 7g).
          label: label('Legături și surse', 'Links and sources'),
          fields: [
            // The product page does not show a contact person yet.
            adminForm({
              name: 'advisor',
              type: 'relationship',
              relationTo: 'people',
              label: label('Persoană de contact', 'Contact person'),
            }),
            adminForm({
              name: 'relatedProducts',
              type: 'relationship',
              relationTo: 'finance-products',
              hasMany: true,
              filterOptions: ({ id }) => (id ? { id: { not_equals: id } } : true),
            }),
            adminForm({
              name: 'relatedGuides',
              type: 'relationship',
              relationTo: 'guides',
              hasMany: true,
            }),
            sources,
          ],
        },
        seoTab,
      ],
    },
    productReview,
    enrichmentLedger,
  ],
}
