import type { CollectionSlug, Payload } from 'payload'

/**
 * True when a published document carries a newer unpublished draft. A deploy step must not write
 * to it: saved as a draft, the change never reaches the public page; saved without one, Payload
 * lays it over the draft and writes that, still a draft, onto the public document.
 */
export async function hasPendingDraft(
  payload: Payload,
  collection: CollectionSlug,
  id: number,
): Promise<boolean> {
  const latest = (await payload.findByID({ collection, id, depth: 0, draft: true })) as {
    _status?: string | null
  }
  if (latest._status !== 'draft') return false
  const { totalDocs } = await payload.count({
    collection,
    where: { id: { equals: id }, _status: { equals: 'published' } },
  })
  return totalDocs > 0
}
