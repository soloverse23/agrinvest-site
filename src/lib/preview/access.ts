import type { CollectionSlug, PayloadRequest } from 'payload'

import { editScope } from '@/lib/panel/access'

/** May this account edit this very document? Judged on its newest version, as a save is. */
export async function mayEditDoc(
  req: PayloadRequest,
  slug: CollectionSlug,
  id: number,
): Promise<boolean> {
  const scope = await editScope(req, slug)
  if (scope === false) return false
  if (scope === true) return true
  const { totalDocs } = await req.payload.find({
    collection: slug,
    where: { and: [{ id: { equals: id } }, scope] },
    draft: true,
    depth: 0,
    limit: 1,
    overrideAccess: true,
  })
  return totalDocs > 0
}
