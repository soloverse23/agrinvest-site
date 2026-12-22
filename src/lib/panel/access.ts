import type { CollectionSlug, PayloadRequest, Where } from 'payload'

import { staffRequest } from '@/access'

/**
 * What of a collection the account may change, by the collection's own update access:
 * everything (`true`), nothing (`false`) or the documents matching a query. Read access is
 * wider (every staff account reads everything), so it is not used here.
 */
export async function editScope(
  req: PayloadRequest,
  slug: CollectionSlug,
): Promise<boolean | Where> {
  if (!staffRequest(req)) return false
  const update = req.payload.collections[slug].config.access.update
  return update({ req })
}
