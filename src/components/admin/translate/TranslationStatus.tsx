import type { Payload } from 'payload'

import { statusLine } from '@/lib/translate/status'

/** Server component in the document's sidebar. Shows nothing when there is nothing to say. */
export async function TranslationStatus({
  id,
  collectionSlug,
  payload,
  i18n,
}: {
  id?: number | string
  collectionSlug?: string
  payload: Payload
  i18n: { language: string }
}) {
  if (!id || !collectionSlug) return null
  let line: string | null = null
  try {
    line = await statusLine(
      payload,
      collectionSlug,
      Number(id),
      i18n.language === 'en' ? 'en' : 'ro',
    )
  } catch (err) {
    payload.logger.error({ err, msg: 'translation: could not read the status' })
  }
  return line ? (
    <div className="field-type">
      <p role="status">{line}</p>
    </div>
  ) : null
}
