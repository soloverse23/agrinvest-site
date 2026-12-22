import type { Field, GroupField, ArrayField, SelectField } from 'payload'

import { factStatus } from '@/fields'
import { adminForm } from '@/fields/staff'
import { legalStatuses, legalStatusLabels, optionsOf } from '@/lib/finance/options'

export const financeGroup = { ro: 'Finanțare', en: 'Financing' }

const label = (ro: string, en: string) => ({ ro, en })

/**
 * Texts may carry keys like `{{F4.money}}` that the site fills in from the figures register.
 * Said once in the panel, wherever such a key can appear.
 */
export const factKeyHint = {
  ro: 'Codurile dintre acolade, de exemplu {{F4.money}}, se completează automat pe site: vă rugăm să nu le modificați și să nu le ștergeți.',
  en: 'Codes in braces, such as {{F4.money}}, are filled in automatically on the site: please do not change or delete them.',
}

/** Where a public fact comes from. Shown on the page, so every claim can be checked. */
export const sources: ArrayField = {
  name: 'sources',
  type: 'array',
  label: label('Surse (apar pe pagină)', 'Sources (shown on the page)'),
  labels: { singular: label('Sursă', 'Source'), plural: label('Surse', 'Sources') },
  admin: {
    initCollapsed: true,
    description: label(
      'De unde vine informația; lista apare pe pagină. Adăugați o sursă când scrieți o informație publică nouă (o lege, un termen, o cifră).',
      'Where the information comes from; the list shows on the page. Add a source when you write a new public fact (a law, a deadline, a figure).',
    ),
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'title',
          type: 'text',
          required: true,
          label: label('Numele sursei', 'Source name'),
        },
        {
          name: 'url',
          type: 'text',
          required: true,
          label: label('Adresa web (link)', 'Web address (link)'),
        },
        {
          name: 'retrieved',
          type: 'date',
          required: true,
          label: label('Consultată la data de', 'Read on'),
          admin: { date: { pickerAppearance: 'dayOnly' } },
        },
      ],
    },
  ],
}

/**
 * Who has checked a page, and when. The reviewed files never set these: only the IFN and its
 * lawyer approve, in the admin. `check:finance` fails on anything else once the site is indexable.
 * `status` says whether the figures are confirmed; only a finance product reads it.
 */
const reviewGroup = (status: Field): GroupField => ({
  name: 'review',
  type: 'group',
  label: label('Verificare', 'Review'),
  admin: {
    position: 'sidebar',
    description: label(
      'Se completează doar după verificarea textului de către IFN și jurist.',
      'Filled in only after the IFN and its lawyer have checked the text.',
    ),
  },
  fields: [
    {
      name: 'legalStatus',
      type: 'select',
      required: true,
      defaultValue: 'draft',
      label: label('Stadiul verificării', 'Review stage'),
      options: optionsOf(legalStatuses, legalStatusLabels),
    },
    status,
    {
      name: 'reviewedAt',
      type: 'date',
      label: label('Verificat la data de', 'Checked on'),
      admin: { date: { pickerAppearance: 'dayOnly' } },
    },
    { name: 'reviewedBy', type: 'text', label: label('Verificat de', 'Checked by') },
  ],
})

const figuresStatus = (description?: SelectField['admin']) =>
  factStatus('status', {
    label: label('Starea cifrelor', 'State of the figures'),
    admin: description,
  })

/** Questions and guides: the figures status has no effect there. */
export const review: GroupField = reviewGroup(adminForm(figuresStatus()))

export const productReview: GroupField = reviewGroup(
  figuresStatus({
    description: label(
      'Numai la „Confirmat”, suma maximă și durata din „Limite publicate” sunt trimise motoarelor de căutare.',
      'Only when “Confirmed” are the maximum amount and term in “Published limits” sent to search engines.',
    ),
  }),
)

/** Stable identity for the reviewed files: slugs change, keys do not. */
export const fileKey: Field = adminForm({
  name: 'key',
  type: 'text',
  required: true,
  unique: true,
  index: true,
  validate: (value: null | string | undefined) =>
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value ?? '') || 'Lowercase letters, digits and hyphens only.',
  admin: { position: 'sidebar', description: 'Stable key used by the reviewed files.' },
})
