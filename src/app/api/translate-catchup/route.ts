import type { NextRequest } from 'next/server'

import { adminRequest } from '@/access/departments'
import { payloadClient } from '@/lib/content/payload'
import { catchupPlan, catchupRun } from '@/lib/translate/catchup'
import { translationEnabled } from '@/lib/translate/config'

/**
 * For an administrator signed in to the panel, in the browser; no script or deploy step calls
 * it. Opening it lists the jobs that would be created or, after a failure, opened again, and gives
 * a confirm address; opening that one does it, if nothing changed meanwhile.
 */
export const maxDuration = 60

const note = {
  ro: 'Dacă deschideți adresa din «confirm», aceste texte se traduc automat și se publică direct pe site, fără altă confirmare.',
  en: 'If you open the address in "confirm", these texts are translated automatically and published on the site directly, without another confirmation.',
}

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: NextRequest) {
  if (!translationEnabled()) return answer({ error: 'Not found' }, 404)
  const payload = await payloadClient()
  const { user } = await payload.auth({ headers: request.headers })
  if (!user || !adminRequest({ user }))
    return answer({ error: 'Sign in to the panel as an administrator first.' }, 403)
  const id = user.id as number
  const code = new URL(request.url).searchParams.get('confirm')
  if (code) {
    const created = await catchupRun(payload, id, code)
    if (created) return answer({ created })
  }
  const { plan, code: next } = await catchupPlan(payload, id)
  const confirm = next
    ? `${new URL(request.url).origin}/api/translate-catchup?confirm=${next}`
    : null
  // A code that no longer fits: the plan changed, so the new one has to be confirmed.
  return answer({ note, plan, confirm }, code ? 409 : 200)
}
