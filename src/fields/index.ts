import {
  slugField,
  type ArrayField,
  type GroupField,
  type SelectField,
  type UnnamedGroupField,
  type UnnamedTab,
} from 'payload'

import { isAdminField } from '@/access'
import { hiddenFromStaff } from '@/fields/staff'
import { slugify } from '@/lib/slugify'

/** Verification state of a fact, the same three states as `docs/audit/figures-register.md`. */
export const factStatuses = [
  { label: { ro: 'De confirmat', en: 'To confirm' }, value: 'to-confirm' },
  { label: { ro: 'Conflict între surse', en: 'Conflict' }, value: 'conflict' },
  { label: { ro: 'Confirmat', en: 'Confirmed' }, value: 'confirmed' },
] as const

export type FactStatus = (typeof factStatuses)[number]['value']

export const factStatus = (name = 'status', overrides: Partial<SelectField> = {}): SelectField =>
  ({
    name,
    type: 'select',
    required: true,
    defaultValue: 'to-confirm',
    options: [...factStatuses],
    ...overrides,
  }) as SelectField

/**
 * Slug without diacritics, generated from `useAsSlug` until an editor changes it. Only the admin
 * changes a saved slug: it is the live URL, and department accounts only edit text.
 */
export const slug = (useAsSlug = 'title', localized = false): UnnamedGroupField => {
  const row = slugField({
    useAsSlug,
    localized,
    slugify: ({ valueToSlugify }) =>
      typeof valueToSlugify === 'string' ? slugify(valueToSlugify) : undefined,
  })
  // Payload's slug component renders the field's label but no description, so the help text
  // sits on an unnamed group around it (no column, no change to the data).
  // No `admin.condition` on either. Payload skips the validation of a hidden field, and the
  // failed validation is what stops a department's "restore version" from saving this
  // document without its Romanian address (the field access drops it from the restored data).
  return {
    type: 'group',
    // Payload shows a group's description only under a group label.
    label: { ro: 'Link', en: 'Link' },
    admin: {
      position: row.admin?.position,
      description: {
        ro: 'Doar administratorul o poate modifica, ca linkurile să nu se schimbe.',
        en: 'Only the administrator can change it, so links stay the same.',
      },
    },
    fields: [
      {
        ...row,
        fields: row.fields.map((field) =>
          field.type === 'text' && field.name === 'slug'
            ? {
                ...field,
                label: {
                  ro: 'Ultima parte a adresei (link)',
                  en: 'Last part of the address (link)',
                },
                access: { ...field.access, update: isAdminField },
              }
            : field,
        ),
      },
    ],
  }
}

/** An internal path (`/contact`) or an absolute https URL. */
const validateHref = (value: unknown) =>
  typeof value !== 'string' || value === '' || /^(\/|https:\/\/|tel:|mailto:)/.test(value)
    ? true
    : 'Use a path that starts with /, or an https://, tel: or mailto: link.'

export const link = (name: string, required = false): GroupField => ({
  name,
  type: 'group',
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'label', type: 'text', localized: true, required },
        { name: 'href', type: 'text', localized: true, required, validate: validateHref },
      ],
    },
  ],
})

/** Question and answer pairs; rendered as an FAQ section with FAQPage JSON-LD. */
export const faq: ArrayField = {
  name: 'faq',
  type: 'array',
  // The whole list is per language: each language has its own questions, and saving one
  // language never replaces the other's rows.
  localized: true,
  label: { ro: 'Întrebări frecvente', en: 'FAQ' },
  labels: {
    singular: { ro: 'Întrebare', en: 'Question' },
    plural: { ro: 'Întrebări frecvente', en: 'FAQ' },
  },
  fields: [
    {
      name: 'question',
      type: 'text',
      required: true,
      label: { ro: 'Întrebare', en: 'Question' },
    },
    {
      name: 'answer',
      type: 'textarea',
      required: true,
      label: { ro: 'Răspuns', en: 'Answer' },
    },
  ],
}

/** Per-document SEO overrides. Empty fields fall back to the title, summary and SEO defaults. */
export const seo: GroupField = {
  name: 'seo',
  type: 'group',
  label: 'SEO',
  admin: {
    description: {
      ro: 'Titlu de 30–60 de caractere, descriere de 70–160 (verificate de check:seo). Gol: se folosesc titlul și rezumatul.',
      en: 'Title 30–60 characters, description 70–160 (checked by check:seo). Empty: the title and summary are used.',
    },
  },
  fields: [
    { name: 'title', type: 'text', localized: true, label: { ro: 'Titlu', en: 'Title' } },
    {
      name: 'description',
      type: 'textarea',
      localized: true,
      label: { ro: 'Descriere', en: 'Description' },
    },
    {
      name: 'image',
      type: 'upload',
      relationTo: 'media',
      label: { ro: 'Imagine de distribuire', en: 'Share image' },
    },
    {
      name: 'noindex',
      type: 'checkbox',
      defaultValue: false,
      label: { ro: 'Ascunde de motoarele de căutare', en: 'Hide from search engines' },
    },
  ],
}

/** The SEO tab: search engine texts are the admin's, so department accounts do not see it. */
export const seoTab: UnnamedTab = {
  label: 'SEO',
  admin: { condition: hiddenFromStaff() },
  fields: [seo],
}

/**
 * Latitude and longitude as plain numbers (no PostGIS needed; "nearest base" over a few
 * dozen points is computed in code).
 */
export const coordinates = (name: string, description?: string): GroupField => ({
  name,
  type: 'group',
  admin: description ? { description } : undefined,
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'lat', type: 'number', min: 43, max: 49 },
        { name: 'lng', type: 'number', min: 20, max: 30 },
      ],
    },
  ],
})
