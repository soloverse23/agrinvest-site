import type { CollectionConfig } from 'payload'

import { adminRequest } from '@/access/departments'
import { jobsSlug } from '@/lib/translate/config'

const label = (ro: string, en: string) => ({ ro, en })

/**
 * Texts waiting for a translation, one row per document and source language
 * (`src/lib/translate`). Only the server writes it. It is not staff activity, so it stays out of
 * the activity log, and it is in no panel menu.
 */
export const TranslationJobs: CollectionConfig = {
  slug: jobsSlug,
  labels: {
    singular: label('Traducere în lucru', 'Translation job'),
    plural: label('Traduceri în lucru', 'Translation jobs'),
  },
  admin: { hidden: true },
  // No column in Payload's lock table: an older data migration queries that table with every
  // column of today's config, so a new one would stop the migrations of an empty database.
  lockDocuments: false,
  access: {
    read: ({ req }) => adminRequest(req),
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    /** `<collection>:<document id>:<source language>`. */
    { name: 'ref', type: 'text', required: true, unique: true, index: true },
    { name: 'collectionSlug', type: 'text', required: true, index: true },
    { name: 'docId', type: 'number', required: true },
    { name: 'source', type: 'select', required: true, options: ['ro', 'en'] },
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'open',
      options: ['open', 'published', 'failed'],
      index: true,
    },
    /** The fields, each with the source text the other language still matches. */
    { name: 'entries', type: 'json' },
    { name: 'attempts', type: 'number', defaultValue: 0 },
    /** The checks the last result failed. */
    { name: 'reason', type: 'text' },
  ],
}
