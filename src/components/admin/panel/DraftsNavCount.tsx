import type { Payload, TypedUser } from 'payload'
import React from 'react'

import { countDrafts } from '@/lib/panel/drafts'

/** The number beside "Ciorne" in the sidebar. A failed count shows no number. */
export async function DraftsNavCount({
  payload,
  user,
}: {
  payload: Payload
  user: TypedUser | null
}) {
  const total = await countDrafts({ payload, user }).catch(() => null)
  return total === null ? null : <span className="panel-card__count">{total}</span>
}
