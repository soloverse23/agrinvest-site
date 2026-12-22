import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import { createLocalReq } from 'payload'

import { staffRequest } from '@/access'
import { isLocale, type Locale } from '@/i18n/config'
import { payloadClient } from '@/lib/content/payload'
import { mayEditDoc } from '@/lib/preview/access'
import { siteAddress } from '@/lib/preview/address'
import { isPreviewable } from '@/lib/preview/collections'
import { latestVersion } from '@/lib/preview/draft'

const headersOfAnswer = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex',
}

const missing: Record<Locale, string> = {
  ro: 'Acest text nu are încă o pagină în română: completați titlul și salvați ciorna.',
  en: 'Acest text nu are încă o versiune în engleză: completați titlul în engleză și salvați ciorna. / This text has no English version yet: fill in the English title and save the draft.',
}

/**
 * The panel's "Previzualizare": `/next/preview?collection=…&id=…&locale=…`. For a staff account
 * that may edit that document, it turns on Next's draft mode and opens the document's page,
 * whose address is computed here. The page checks the session and the right again on every
 * view (`src/lib/preview/draft.ts`), so the draft-mode cookie alone shows nothing.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const collection = url.searchParams.get('collection')
  const id = Number(url.searchParams.get('id'))
  const locale = url.searchParams.get('locale') ?? 'ro'
  if (!isPreviewable(collection) || !Number.isSafeInteger(id) || id < 1 || !isLocale(locale))
    return new Response('Bad request', { status: 400 })

  const payload = await payloadClient()
  const { user } = await payload.auth({ headers: request.headers })
  const allowed =
    user &&
    staffRequest({ user }) &&
    (await mayEditDoc(await createLocalReq({ user }, payload), collection, id))
  if (!allowed)
    return new Response(
      'Intrați în panou cu un cont care poate edita acest text. / Sign in to the panel with an account that may edit this text.',
      { status: 403, headers: { ...headersOfAnswer, 'Content-Type': 'text/plain; charset=utf-8' } },
    )

  const latest = await latestVersion(collection, { parent: { equals: id } }, locale)
  const address = latest && (await siteAddress(collection, id, latest.version, locale))
  if (!address)
    return new Response(
      `<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Previzualizare</title><p>${missing[locale]}</p><p><a href="/admin/collections/${collection}/${id}?locale=${locale}">Înapoi la editare</a></p></html>`,
      { status: 404, headers: headersOfAnswer },
    )

  ;(await draftMode()).enable()
  redirect(address)
}
