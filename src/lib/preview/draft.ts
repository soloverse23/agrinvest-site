import { draftMode, headers } from 'next/headers'
import {
  afterReadTraverseFields,
  createLocalReq,
  type FlattenedField,
  type PayloadRequest,
  type Where,
} from 'payload'
import { cache } from 'react'

import { staffRequest } from '@/access'
import type { Locale } from '@/i18n/config'
import { payloadClient } from '@/lib/content/payload'

import { mayEditDoc } from './access'
import type { Previewable } from './collections'

/**
 * The only place a public page reads a draft. A draft is returned only when draft mode is on,
 * AND this request carries a live staff session, AND that account may edit this very document.
 * All three are checked at every render: the draft-mode cookie is one value for the whole
 * build, outlives sign-out and says nothing about who holds it. Nothing here is cached.
 */

/** The staff request behind a page view in draft mode, or null. Signed out means no session. */
const staff = cache(async (): Promise<PayloadRequest | null> => {
  if (!(await draftMode()).isEnabled) return null
  const payload = await payloadClient()
  const { user } = await payload.auth({ headers: await headers() })
  return user && staffRequest({ user }) ? createLocalReq({ user }, payload) : null
})

export type Preview<T> = {
  id: number
  /** The unpublished draft, or null when the newest version is the published one. */
  doc: T | null
}

/** The newest version of the one document matching `where` (paths into `version.*`). */
export async function latestVersion(collection: Previewable, where: Where, locale: Locale) {
  const payload = await payloadClient()
  const { docs } = await payload.findVersions({
    collection,
    where: { and: [{ latest: { equals: true } }, where] },
    locale,
    fallbackLocale: false,
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: true,
  })
  return docs[0] as unknown as
    | { id: number; parent: number; version: Record<string, unknown> & { _status?: string } }
    | undefined
}

/**
 * The preview of the document matching `where`, for the current request. Null means "show what
 * visitors see": no draft mode, no staff session, not this account's document, or no match.
 */
export async function previewOf<T>(
  collection: Previewable,
  where: Where,
  locale: Locale,
): Promise<Preview<T> | null> {
  const req = await staff()
  if (!req) return null
  const latest = await latestVersion(collection, where, locale)
  if (!latest || !(await mayEditDoc(req, collection, latest.parent))) return null
  if (latest.version._status !== 'draft') return { id: latest.parent, doc: null }
  const doc = await asVisitor(collection, latest.id, latest.parent, locale)
  // A finance text with no title or address in this language has no page in it.
  if (collection !== 'pages' && !(doc.title && doc.slug)) return null
  return { id: latest.parent, doc: doc as T }
}

const filled = (value: unknown) => value !== undefined && value !== null && value !== ''

type Data = Record<string, unknown>

/**
 * Drafts skip validation. List rows still missing a required value are left out and empty
 * required texts become "", so a half-written draft opens instead of failing the page.
 * Publishing validates them all.
 */
function complete(fields: FlattenedField[], data: Data): void {
  for (const field of fields) {
    if (!('name' in field)) continue
    const value = data[field.name]
    if ((field.type === 'text' || field.type === 'textarea') && field.required && !filled(value))
      data[field.name] = ''
    else if (field.type === 'array' && Array.isArray(value)) {
      const rows = (value as Data[]).filter((row) =>
        field.flattenedFields.every(
          (sub) => !('required' in sub && sub.required) || filled(row[sub.name]),
        ),
      )
      data[field.name] = rows
      for (const row of rows) complete(field.flattenedFields, row)
    } else if (field.type === 'blocks' && Array.isArray(value)) {
      for (const row of value as Data[]) {
        const block = field.blocks.find((b) => b.slug === row.blockType)
        if (block) complete(block.flattenedFields, row)
      }
    } else if ((field.type === 'group' || field.type === 'tab') && value)
      complete(field.flattenedFields, value as Data)
  }
}

/**
 * One saved version, filled in as a visitor would get it if this document alone were
 * published: linked documents, images and field access are read with no account, so other
 * drafts and unpublished contact details stay out.
 */
async function asVisitor(collection: Previewable, versionId: number, id: number, locale: Locale) {
  const payload = await payloadClient()
  const config = payload.collections[collection].config
  // CMS pages fall back to Romanian as they do when published; finance texts never do.
  const req = await createLocalReq(
    { locale, ...(collection === 'pages' ? {} : { fallbackLocale: false }) },
    payload,
  )
  const { docs } = await payload.db.findVersions({
    collection,
    where: { id: { equals: versionId } },
    locale,
    limit: 1,
    pagination: false,
    req,
  })
  const doc = structuredClone({ ...(docs[0].version as Data), id }) as Data & {
    id: number
    title?: string
    slug?: string
  }
  const fieldPromises: Promise<void>[] = []
  const populationPromises: Promise<void>[] = []
  afterReadTraverseFields({
    collection: config,
    context: req.context,
    currentDepth: 1,
    depth: collection === 'finance-questions' ? 1 : 2,
    doc,
    draft: false,
    fallbackLocale: req.fallbackLocale!,
    fieldDepth: 0,
    fieldPromises,
    fields: config.fields,
    findMany: false,
    flattenLocales: true,
    global: null,
    locale,
    overrideAccess: false,
    parentIndexPath: '',
    parentIsLocalized: false,
    parentPath: '',
    parentSchemaPath: '',
    populationPromises,
    req,
    showHiddenFields: false,
    siblingDoc: doc,
  })
  while (fieldPromises.length > 0 || populationPromises.length > 0) {
    await Promise.all(fieldPromises.splice(0))
    await Promise.all(populationPromises.splice(0))
  }
  complete(config.flattenedFields, doc)
  return doc
}

export type Viewed<T> = {
  doc: T | null
  /** Set only for the staff account the preview was checked for; `draft`: unpublished text. */
  preview?: { id: number; draft: boolean }
}

/** What a route shows: the previewed draft, or else what `published` gives every visitor. */
export async function viewOf<T>(
  collection: Previewable,
  where: Where,
  locale: Locale,
  published: () => Promise<T | null>,
): Promise<Viewed<T>> {
  const preview = await previewOf<T>(collection, where, locale)
  if (preview?.doc) return { doc: preview.doc, preview: { id: preview.id, draft: true } }
  const doc = await published()
  return { doc, preview: doc && preview ? { id: preview.id, draft: false } : undefined }
}
