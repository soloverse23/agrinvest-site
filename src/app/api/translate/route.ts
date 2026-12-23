import { timingSafeEqual } from 'crypto'
import type { NextRequest } from 'next/server'
import { z } from 'zod'

import { payloadClient } from '@/lib/content/payload'
import { minTokenLength } from '@/lib/translate/config'
import { acceptResult, listOffers } from '@/lib/translate/jobs'

/**
 * The translation runner's endpoint. `Authorization: Bearer $TRANSLATE_TOKEN`. Without a token
 * of at least 32 characters the feature is off and both methods answer 404; a wrong token is 401.
 *
 * GET: up to 5 jobs to translate now, oldest first. Published text only.
 *   200 {"jobs":[{
 *         "id": 12, "revision": "<hex>",
 *         "collection": "finance-questions", "documentId": 3, "from": "ro", "to": "en",
 *         "pieces": [{"id": "answer#0", "source": "<new text>",
 *                     "previousSource": "<old text>" | null, "current": "<text in 'to'>" | null}],
 *         "glossary": [{"ro": "gaj", "en": "pledge"}]
 *       }]}
 *   Texts hold numbered tags (`<1>..</1>`, `<2/>`) and `{{KEY}}` codes, which must all stay;
 *   `<` and `&` of the text itself are written `&lt;` and `&amp;`. `pieces` may be empty (text
 *   was only removed): return `{}` for it without calling a model.
 *
 * POST: {"id": 12, "revision": "<hex>", "pieces": {"answer#0": "<translation>"}}
 *   200 {"ok":true,"status":"published"}       the translated fields are published
 *   400 {"error":"bad-request"}                not this JSON
 *   409 {"error":"closed"|"stale"|"draft-waiting"}  nothing changed, not counted; GET again
 *   413 {"error":"too-large"}                  body over 256 KiB
 *   422 {"error":"check-failed","reason":"numbers, tags","problems":[{"piece":"answer#0",
 *        "checks":["numbers"]}],"jobStatus":"open"|"failed"}   the second 422 sets "failed"
 */
export const maxDuration = 60

const maxBody = 256 * 1024

const resultSchema = z.strictObject({
  id: z.number().int().positive(),
  revision: z.string().min(1).max(100),
  pieces: z.record(z.string().max(200), z.string()),
})

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** The refusal, or `null` for the right token. */
function refusal(request: NextRequest): Response | null {
  const token = process.env.TRANSLATE_TOKEN ?? ''
  if (token.length < minTokenLength) return answer({ error: 'Not found' }, 404)
  const given = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${token}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? null
    : answer({ error: 'Unauthorised' }, 401)
}

/** The body as text, or `null` once it passes the limit. */
async function readLimited(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBody) return null
  const reader = request.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  for (let size = 0; ;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(chunks).toString('utf8')
    size += value.byteLength
    if (size > maxBody) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
}

export async function GET(request: NextRequest) {
  const refused = refusal(request)
  if (refused) return refused
  return answer({ jobs: await listOffers(await payloadClient()) })
}

export async function POST(request: NextRequest) {
  const refused = refusal(request)
  if (refused) return refused
  const text = await readLimited(request)
  if (text === null) return answer({ error: 'too-large' }, 413)
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return answer({ error: 'bad-request' }, 400)
  }
  const result = resultSchema.safeParse(json)
  if (!result.success) return answer({ error: 'bad-request' }, 400)
  const outcome = await acceptResult(await payloadClient(), result.data)
  return answer(outcome.body, outcome.status)
}
