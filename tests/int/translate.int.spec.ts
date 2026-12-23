// Signing in needs Node's own byte arrays, which the default jsdom environment replaces.
// @vitest-environment node
/**
 * RO/EN translation, driven by the requests the panel and the runner send. The "model"
 * is a plain function here. Uses throw-away documents (`zz-tr-*`) and removes them.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import config from '@payload-config'
import type { NextRequest } from 'next/server'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { GET as catchup } from '@/app/api/translate-catchup/route'
import { GET, POST } from '@/app/api/translate/route'
import { checkPiece } from '@/lib/translate/checks'
import type { Offer } from '@/lib/translate/jobs'
import { statusLine } from '@/lib/translate/status'
import { rt } from '../../src/lib/richtext'

import { applyFinance } from '../../scripts/finance/apply'

// Documents are read loosely: the assertions name what they expect.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>

const token = 'zz-translate-token-0123456789-0123456789'
const password = 'zz-tr-password-1'
const emails = { admin: 'zz-tr-admin@example.test', ifn: 'zz-tr-ifn@example.test' }

let payload: Payload
const session = { admin: '', ifn: '' }
let productId: number
let serial = 0
const made: { collection: 'finance-questions' | 'finance-products'; id: number }[] = []

async function rest(method: string, url: string, body?: unknown, who: 'admin' | 'ifn' = 'admin') {
  const res = await handleEndpoints({
    config,
    request: new Request(`http://localhost:3100/api${url}`, {
      method,
      headers: { Authorization: `JWT ${session[who]}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }),
  })
  return { status: res.status, body: (await res.json()) as Doc }
}

const q = '/finance-questions'
const ok = (res: { status: number; body: Doc }) =>
  expect(res.status, JSON.stringify(res.body).slice(0, 500)).toBeLessThan(300)

/** The panel's Publish button: the form of the open language. */
const publish = async (id: number, locale: string, data: Doc = {}, collection = q) =>
  ok(
    await rest('PATCH', `${collection}/${id}?depth=0&locale=${locale}`, {
      ...data,
      _status: 'published',
    }),
  )
const saveDraft = async (id: number, locale: string, data: Doc) =>
  ok(
    await rest('PATCH', `${q}/${id}?draft=true&depth=0&locale=${locale}`, {
      ...data,
      _status: 'draft',
    }),
  )
/** The list's "Publish" for selected rows, as Payload's PublishMany sends it. */
const bulkPublish = async (ids: number[], locale: string) => {
  const where = ids.map((id, i) => `where[and][0][id][in][${i}]=${id}`).join('&')
  const res = await rest('PATCH', `${q}?limit=0&locale=${locale}&${where}&draft=true`, {
    _status: 'published',
  })
  ok(res)
  expect(res.body.errors).toEqual([])
  expect(res.body.docs).toHaveLength(ids.length)
}

const read = async (
  id: number,
  draft = false,
  collection: 'finance-questions' | 'finance-products' = 'finance-questions',
) => (await payload.findByID({ collection, id, draft, locale: 'all', depth: 0 })) as unknown as Doc

const jobsOf = async (id: number, collection = 'finance-questions') =>
  (
    await payload.find({
      collection: 'translation-jobs',
      where: { and: [{ collectionSlug: { equals: collection } }, { docId: { equals: id } }] },
      pagination: false,
      depth: 0,
    })
  ).docs as unknown as Doc[]
const allJobs = async () =>
  (await payload.find({ collection: 'translation-jobs', pagination: false, depth: 0 }))
    .docs as unknown as Doc[]
/** `ro open answer title` per job. */
const summary = async (id: number, collection?: string) =>
  (await jobsOf(id, collection)).map(
    (j) =>
      `${j.source} ${j.status} ${(j.entries as Doc[])
        .map((e) => e.path)
        .sort()
        .join(' ')}`,
  )
const clearJobs = () => payload.delete({ collection: 'translation-jobs', where: {} })

/** The document as stored: its main row, its newest version and the number of versions. */
async function stateOf(
  id: number,
  collection: 'finance-questions' | 'finance-products' = 'finance-questions',
) {
  const main = await payload.db.findOne({ collection, where: { id: { equals: id } } })
  const { docs, totalDocs } = await payload.db.findVersions({
    collection,
    where: { and: [{ parent: { equals: id } }, { latest: { equals: true } }] },
  })
  const all = await payload.countVersions({ collection, where: { parent: { equals: id } } })
  expect(totalDocs).toBe(1)
  return {
    main: main as unknown as Doc,
    version: (docs[0] as unknown as Doc).version as Doc,
    versions: all.totalDocs,
  }
}

/** The day the panel line names: the job row's last change, in Romanian time. */
const publishedOn = async (id: number) =>
  new Intl.DateTimeFormat('ro-RO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Bucharest',
  }).format(new Date((await jobsOf(id))[0].updatedAt as string))

const request = (method: string, body?: string, auth: string = `Bearer ${token}`) =>
  new Request('http://localhost:3100/api/translate', {
    method,
    headers: { authorization: auth, 'content-type': 'application/json' },
    body,
  }) as unknown as NextRequest

const offers = async () => {
  const res = await GET(request('GET'))
  expect(res.status).toBe(200)
  return ((await res.json()) as { jobs: Offer[] }).jobs
}
const offerFor = async (id: number) => {
  const offer = (await offers()).find((o) => o.documentId === id)
  expect(offer, 'the document is offered').toBeDefined()
  return offer!
}

/** The fake model: keeps tags, codes and numbers, so it passes the check. */
const model = (text: string) => `T: ${text}`
const answers = (offer: Offer, translate: (text: string) => string = model) =>
  Object.fromEntries(offer.pieces.map((p) => [p.id, translate(p.source)]))
const send = async (
  offer: Offer,
  pieces: Record<string, string> = answers(offer),
  revision = offer.revision,
) => {
  const res = await POST(request('POST', JSON.stringify({ id: offer.id, revision, pieces })))
  return { status: res.status, body: (await res.json()) as Doc }
}

const factors = (doc: Doc, l: string) => (doc.factors[l] as Doc[]).map((r) => r.text)

/** A published question in both languages, written without a user as the seed does. */
async function question(extra: { ro?: Doc; en?: Doc } = {}) {
  const n = ++serial
  const created = await payload.create({
    collection: 'finance-questions',
    locale: 'ro',
    data: {
      key: `zz-tr-q${n}`,
      topic: 'cost',
      product: productId,
      title: `Întrebarea ${n}`,
      slug: `zz-tr-intrebarea-${n}`,
      generateSlug: false,
      answer: 'Până la 5 ani.',
      factors: [{ text: 'primul' }, { text: 'al doilea' }],
      ...extra.ro,
      _status: 'published',
    } as never,
  })
  await payload.update({
    collection: 'finance-questions',
    id: created.id,
    locale: 'en',
    data: {
      title: `Question ${n}`,
      slug: `zz-tr-question-${n}`,
      generateSlug: false,
      answer: 'Up to 5 years.',
      factors: [{ text: 'first' }, { text: 'second' }],
      ...extra.en,
      _status: 'published',
    } as never,
  })
  made.push({ collection: 'finance-questions', id: created.id as number })
  return created.id as number
}

beforeAll(async () => {
  payload = await getPayload({ config })
  for (const [who, email] of Object.entries(emails) as ['admin' | 'ifn', string][]) {
    await payload.delete({ collection: 'users', where: { email: { equals: email } } })
    await payload.create({
      collection: 'users',
      data: { email, username: `zz-tr-${who}`, password, name: who, roles: [who] } as never,
    })
    session[who] = (
      await payload.login({ collection: 'users', data: { email, password } as never })
    ).token as string
  }
  const product = await payload.create({
    collection: 'finance-products',
    draft: true,
    data: { title: 'zz-tr', key: 'zz-tr-p', slug: 'zz-tr-p' } as never,
  })
  productId = product.id as number
  made.push({ collection: 'finance-products', id: productId })
}, 240_000)

beforeEach(async () => {
  vi.stubEnv('TRANSLATE_TOKEN', token)
  await clearJobs()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

afterAll(async () => {
  for (const { collection, id } of made.reverse()) await payload.delete({ collection, id })
  await clearJobs()
  await payload.delete({
    collection: 'users',
    where: { email: { in: Object.values(emails) } },
  })
}, 120_000)

describe('when a job is made', () => {
  it('a single publish queues the changed field and changes nothing else', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    expect(await summary(id)).toEqual(['ro open answer'])
    const doc = await read(id)
    expect(doc.answer).toEqual({ ro: 'Până la 7 ani.', en: 'Up to 5 years.' })
    expect((await read(id, true)).answer).toEqual(doc.answer)
    const offer = await offerFor(id)
    expect(offer).toMatchObject({ collection: 'finance-questions', from: 'ro', to: 'en' })
    expect(offer.pieces).toEqual([
      {
        id: 'answer#0',
        source: 'Până la 7 ani.',
        previousSource: 'Până la 5 ani.',
        current: 'Up to 5 years.',
      },
    ])
    expect(await statusLine(payload, 'finance-questions', id, 'ro')).toBe(
      'Traducerea este în așteptare.',
    )
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBe('Translation is waiting.')
  })

  it('a bulk publish of 13 with waiting drafts queues 13 jobs, offered five at a time', async () => {
    const ids: number[] = []
    for (let i = 0; i < 13; i++) ids.push(await question())
    for (const id of ids) await saveDraft(id, 'ro', { answer: 'Până la 9 ani.' })
    expect(await allJobs()).toEqual([])
    await bulkPublish(ids, 'ro')
    for (const id of ids) expect(await summary(id)).toEqual(['ro open answer'])
    const first = await offers()
    expect(first).toHaveLength(5)
    ok(await send(first[0]))
    expect((await offers()).map((o) => o.id)).not.toContain(first[0].id)
    expect(await offers()).toHaveLength(5)
  }, 240_000)

  it('English to Romanian', async () => {
    const id = await question()
    await publish(id, 'en', { answer: 'Up to 8 years.' })
    expect(await summary(id)).toEqual(['en open answer'])
    const offer = await offerFor(id)
    expect([offer.from, offer.to]).toEqual(['en', 'ro'])
    ok(await send(offer, { 'answer#0': 'Până la 8 ani, cu ş şi ţ.' }))
    // Cedilla letters are written with comma below.
    expect((await read(id)).answer.ro).toBe('Până la 8 ani, cu ș și ț.')
    const day = await publishedOn(id)
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBe(
      `The Romanian translation was published automatically on ${day}.`,
    )
    expect(await statusLine(payload, 'finance-questions', id, 'ro')).toBe(
      `Traducerea în română a fost publicată automat pe ${day}.`,
    )
  })

  it('both languages changed in one publish: none', async () => {
    const id = await question()
    await saveDraft(id, 'en', { answer: 'Up to 6 years.' })
    await publish(id, 'ro', { answer: 'Până la 6 ani.' })
    expect((await read(id)).answer).toEqual({ ro: 'Până la 6 ani.', en: 'Up to 6 years.' })
    expect(await allJobs()).toEqual([])
  })

  it('no text change: none', async () => {
    const id = await question()
    await publish(id, 'ro', { order: 3 })
    await publish(id, 'ro')
    expect(await allJobs()).toEqual([])
  })

  it('a save without a user, and apply:finance, make none', async () => {
    const id = await question()
    await payload.update({
      collection: 'finance-questions',
      id,
      locale: 'ro',
      data: { answer: 'Fără cont.', _status: 'published' } as never,
    })
    await applyFinance(payload, () => {})
    expect(await allJobs()).toEqual([])
  }, 240_000)

  it('draft save, unpublish and version restore make none', async () => {
    const id = await question()
    await saveDraft(id, 'ro', { answer: 'Ciornă.' })
    ok(await rest('PATCH', `${q}/${id}?depth=0&locale=ro`, { _status: 'draft' }))
    const { docs } = await payload.findVersions({
      collection: 'finance-questions',
      where: { parent: { equals: id } },
      sort: 'createdAt',
      pagination: false,
    })
    ok(await rest('POST', `${q}/versions/${docs[0].id}?locale=ro`))
    expect(await allJobs()).toEqual([])
  })

  it('the published row is not touched by a publish without a change; a new change reopens it', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    ok(await send(await offerFor(id), { 'answer#0': 'Up to 7 years.' }))
    expect(await summary(id)).toEqual(['ro published answer'])
    expect(await offers()).toEqual([])
    const day = await publishedOn(id)
    expect(await statusLine(payload, 'finance-questions', id, 'ro')).toBe(
      `Traducerea în engleză a fost publicată automat pe ${day}.`,
    )
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBe(
      `The English translation was published automatically on ${day}.`,
    )
    await publish(id, 'ro', { answer: 'Până la 8 ani.' })
    expect(await summary(id)).toEqual(['ro open answer'])
    expect((await offerFor(id)).pieces[0]).toMatchObject({
      source: 'Până la 8 ani.',
      previousSource: 'Până la 7 ani.',
      current: 'Up to 7 years.',
    })
    ok(await send(await offerFor(id), { 'answer#0': 'Up to 8 years.' }))
    const rows = await jobsOf(id)
    await publish(id, 'ro')
    expect(await jobsOf(id)).toStrictEqual(rows)
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toContain('automatically')
    // A person writes both languages: nothing is a translation any more, and the row goes.
    await saveDraft(id, 'en', { answer: 'Up to 9 years.' })
    await publish(id, 'ro', { answer: 'Până la 9 ani.' })
    expect(await allJobs()).toEqual([])
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBeNull()
  })

  /** RO published by a person, its EN by the system. */
  async function translated(extra: Doc = {}) {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.', ...extra })
    ok(await send(await offerFor(id)))
    return id
  }

  it('a correction of a published translation makes no job back, nor does a second one', async () => {
    const id = await translated()
    const ro = (await read(id)).answer.ro
    const rows = await jobsOf(id)
    for (const answer of ['Up to 7 years, corrected.', 'Up to 7 years, corrected again.']) {
      await publish(id, 'en', { answer })
      expect((await read(id)).answer).toStrictEqual({ ro, en: answer })
      expect(await jobsOf(id)).toStrictEqual(rows)
      expect(await offers()).toEqual([])
    }
  })

  it('a later Romanian change asks only its piece and keeps the corrected English', async () => {
    const id = await question()
    const rows = (...texts: string[]) => texts.map((text) => ({ text }))
    await publish(id, 'ro', { factors: rows('unu', 'doi') })
    ok(await send(await offerFor(id)))
    await publish(id, 'en', { factors: rows('one', 'two, corrected') })
    await publish(id, 'ro', { factors: rows('trei', 'doi') })
    const offer = await offerFor(id)
    expect(offer).toMatchObject({ from: 'ro', to: 'en' })
    expect(offer.pieces).toEqual([expect.objectContaining({ source: 'trei', current: 'one' })])
    ok(await send(offer, { [offer.pieces[0].id]: 'three' }))
    expect(factors(await read(id), 'en')).toEqual(['three', 'two, corrected'])
    expect(await summary(id)).toEqual(['ro published factors'])
  })

  it('the mark of a field survives new jobs, failures and other publishes', async () => {
    const id = await translated()
    await publish(id, 'ro', { title: 'Alt titlu' })
    expect(await summary(id)).toEqual(['ro open answer title'])
    expect((await offerFor(id)).pieces.map((p) => p.id)).toEqual(['title#0'])
    await send(await offerFor(id), {})
    await send(await offerFor(id), {})
    await publish(id, 'en', { answer: 'Up to 7 years, corrected.' })
    expect(await summary(id)).toEqual(['ro failed answer title'])
    // The failed field is written by hand: only the mark is left, and nothing has failed.
    await publish(id, 'en', { title: 'Other title' })
    expect(await summary(id)).toEqual(['ro open answer'])
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBeNull()
  })

  it('a translation closed by hand stays marked if the field had one before', async () => {
    const id = await translated()
    await publish(id, 'ro', { answer: 'Până la 8 ani.' })
    await publish(id, 'en', { answer: 'Up to 8 years, by hand.' })
    expect(await summary(id)).toEqual(['ro open answer'])
    expect(await offers()).toEqual([])
    await publish(id, 'en', { answer: 'Up to 8 years, corrected.' })
    expect(await offers()).toEqual([])
  })

  it('English the system never published still makes a job back', async () => {
    const id = await translated()
    await publish(id, 'en', { title: 'Hand title' })
    expect(await summary(id)).toEqual(['en open title', 'ro published answer'])
    expect(await offerFor(id)).toMatchObject({ from: 'en', to: 'ro' })
  })

  it('a row written without marks works as before', async () => {
    const id = await translated()
    await payload.update({
      collection: 'translation-jobs',
      where: { docId: { equals: id } },
      data: { entries: [] },
    })
    await publish(id, 'en', { answer: 'Up to 7 years, corrected.' })
    expect(await summary(id)).toEqual(['en open answer'])
  })

  it('a correction of translated Romanian makes no job back to English', async () => {
    const id = await question()
    await publish(id, 'en', { answer: 'Up to 7 years.' })
    ok(await send(await offerFor(id), { 'answer#0': 'Până la 7 ani.' }))
    await publish(id, 'ro', { answer: 'Până la 7 ani, corectat.' })
    expect(await summary(id)).toEqual(['en published answer'])
    expect(await offers()).toEqual([])
  })

  it('a second publish replaces the job and keeps the oldest text; the late result is refused', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 6 ani.' })
    const early = await offerFor(id)
    await publish(id, 'ro', { answer: 'Până la 7 ani.', title: 'Alt titlu' })
    expect(await summary(id)).toEqual(['ro open answer title'])
    const late = await send(early)
    expect([late.status, late.body.error]).toEqual([409, 'stale'])
    expect((await read(id, true)).answer.en).toBe('Up to 5 years.')
    const offer = await offerFor(id)
    expect(offer.pieces.find((p) => p.id === 'answer#0')!.previousSource).toBe('Până la 5 ani.')
    // Back to the old text: the field leaves the job.
    await publish(id, 'ro', { answer: 'Până la 5 ani.' })
    expect(await summary(id)).toEqual(['ro open title'])
  })

  it('a person writing the other language by hand closes the field', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    await publish(id, 'en', { answer: 'Up to 7 years, by hand.' })
    expect(await allJobs()).toEqual([])
  })

  it('an error in the job code does not fail the publish', async () => {
    const id = await question()
    const create = payload.db.create.bind(payload.db)
    vi.spyOn(payload.db, 'create').mockImplementation(async (args) => {
      if (args.collection === 'translation-jobs') throw new Error('zz: job write fails')
      return create(args)
    })
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    expect((await read(id)).answer.ro).toBe('Până la 7 ani.')
    expect(await allJobs()).toEqual([])
  })
})

describe('what is sent and saved', () => {
  const practice = (l: 'ro' | 'en', second: string) =>
    rt(
      l === 'ro'
        ? `## Exemplu\n\n${second}\n\nVezi [ghidul](/finantare/intrebari/zz-tr-nimic) **acum**.`
        : `## Example\n\n${second}\n\nSee [the guide](/en/financing/questions/zz-tr-nothing) **now**.`,
    )

  it('only the changed pieces; the others stay exactly as they were', async () => {
    const id = await question({
      ro: { practice: practice('ro', 'Rate la 2 ani.') },
      en: { practice: practice('en', 'Instalments at 2 years.') },
    })
    const before = await read(id)
    await publish(id, 'ro', {
      practice: practice('ro', 'Rate la 3 ani.'),
      factors: [{ text: 'primul' }, { text: 'al treilea' }],
    })
    const offer = await offerFor(id)
    expect(offer.pieces.map((p) => [p.id, p.source, p.current])).toEqual([
      ['factors#1', 'al treilea', 'second'],
      ['practice#1', 'Rate la 3 ani.', 'Instalments at 2 years.'],
    ])
    ok(await send(offer, { 'factors#1': 'third', 'practice#1': 'Instalments at 3 years.' }))
    const after = await read(id)
    expect(factors(after, 'en')).toEqual(['first', 'third'])
    const blocks = after.practice.en.root.children
    const old = before.practice.en.root.children
    expect(blocks[1].children.map((c: Doc) => c.text)).toEqual(['Instalments at 3 years.'])
    expect([blocks[0], blocks[2]]).toEqual([old[0], old[2]])
    // Nothing else moved.
    expect(after.answer).toEqual(before.answer)
    expect(after.title).toEqual(before.title)
  })

  it('rich text comes back in the source structure, with tags, formats and link addresses', async () => {
    const id = await question()
    await publish(id, 'ro', {
      practice: rt('Vezi [ghidul](/finantare/intrebari/zz-tr-nimic) **acum** pentru {{S1}}.'),
    })
    const offer = await offerFor(id)
    expect(offer.pieces[0].source).toBe('Vezi <1>ghidul</1> <2>acum</2> pentru {{S1}}.')
    ok(await send(offer, { 'practice#0': 'See <1>the guide</1> <2>now</2> for {{S1}}.' }))
    const nodes = (await read(id)).practice.en.root.children[0].children as Doc[]
    expect(nodes.map((n) => n.type)).toEqual(['text', 'link', 'text', 'text', 'text'])
    expect(nodes[1].fields.url).toBe('/finantare/intrebari/zz-tr-nimic')
    expect(nodes[3]).toMatchObject({ text: 'now', format: 1 })
  })

  it('a removed row needs no translation and still reaches the other language', async () => {
    const id = await question({
      ro: { factors: [{ text: 'unu' }, { text: 'doi' }, { text: 'trei' }] },
      en: { factors: [{ text: 'one' }, { text: 'two' }, { text: 'three' }] },
    })
    await publish(id, 'ro', { factors: [{ text: 'unu' }, { text: 'trei' }] })
    const offer = await offerFor(id)
    expect(offer.pieces).toEqual([])
    ok(await send(offer, {}))
    expect(factors(await read(id), 'en')).toEqual(['one', 'three'])
  })

  it('a translated title never changes the address', async () => {
    const id = await question({ en: { generateSlug: true } })
    const before = (await read(id)).slug
    await publish(id, 'ro', { title: 'Un titlu nou' })
    ok(await send(await offerFor(id), { 'title#0': 'A new title' }))
    expect((await read(id)).title.en).toBe('A new title')
    expect((await read(id)).slug).toEqual(before)
  })

  it('a document published in one language only gets the other one published', async () => {
    const n = ++serial
    const res = await rest('POST', `${q}?depth=0&locale=ro`, {
      key: `zz-tr-q${n}`,
      topic: 'cost',
      product: productId,
      title: `Întrebare nouă ${n}`,
      slug: `zz-tr-noua-${n}`,
      generateSlug: false,
      answer: 'Răspuns.',
      factors: [{ text: 'unu' }, { text: 'doi' }],
      _status: 'published',
    })
    ok(res)
    const id = res.body.doc.id as number
    made.push({ collection: 'finance-questions', id })
    const offer = await offerFor(id)
    expect(offer.pieces.map((p) => p.id)).toEqual(['title#0', 'answer#0', 'factors#0', 'factors#1'])
    expect(offer.pieces[1]).toMatchObject({ previousSource: null, current: null })
    ok(await send(offer))
    const doc = await read(id)
    expect(doc.title.en).toBe(`T: Întrebare nouă ${n}`)
    expect(factors(doc, 'en')).toEqual(['T: unu', 'T: doi'])
    expect(doc.slug.ro).toBe(`zz-tr-noua-${n}`)
    expect(doc.slug.en).toBe(`t-intrebare-noua-${n}`)
  })

  it('the glossary terms that occur come with the job', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Un gaj poate fi cerut.' })
    expect((await offerFor(id)).glossary).toEqual([{ ro: 'gaj', en: 'pledge' }])
  })

  it('the loan and land terms come with the job', async () => {
    const id = await question()
    await publish(id, 'ro', {
      answer: 'Teren extravilan: rata la credit sau rata creditului.',
    })
    expect((await offerFor(id)).glossary).toEqual([
      { ro: 'extravilan', en: 'outside built-up areas (extravilan)' },
      { ro: 'rata la credit', en: 'loan instalment' },
      { ro: 'rata creditului', en: 'loan instalment' },
    ])
  })

  it.each(['ro', 'en'])(
    "a person's %s draft stays a draft; the job is taken up once it is published",
    async (lang) => {
      const id = await question()
      await publish(id, 'ro', { answer: 'Până la 7 ani.' })
      const offer = await offerFor(id)
      await saveDraft(id, lang, { title: 'Încă lucrez zz-secret' })
      const listed = await offers()
      expect(listed.map((o) => o.documentId)).not.toContain(id)
      expect(JSON.stringify(listed)).not.toContain('zz-secret')
      const stored = await stateOf(id)
      const res = await send(offer)
      expect([res.status, res.body.error]).toEqual([409, 'draft-waiting'])
      expect(await stateOf(id)).toStrictEqual(stored)
      expect((await jobsOf(id))[0]).toMatchObject({ status: 'open', attempts: 0 })
      expect(await statusLine(payload, 'finance-questions', id, 'en')).toBe(
        'Translation is waiting.',
      )
      await publish(id, lang)
      const next = (await offers()).find((o) => o.documentId === id && o.from === 'ro')!
      ok(await send(next))
      expect((await read(id)).answer.en).toBe('T: Până la 7 ani.')
    },
  )

  it('a discarded draft frees the job', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const title = (await read(id)).title.en as string
    await saveDraft(id, 'en', { title: 'Thrown away' })
    expect(await offers()).toEqual([])
    // "Revert to published": the panel publishes what is public.
    await publish(id, 'en', { title })
    ok(await send(await offerFor(id)))
    expect((await read(id)).title.en).toBe(title)
  })

  it('two results at once: one publish, one refusal', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const offer = await offerFor(id)
    const { versions } = await stateOf(id)
    const both = await Promise.all([send(offer), send(offer)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await stateOf(id)).versions).toBe(versions + 1)
  })

  it('two bad results give failed; a newer publish opens the job again', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const offer = await offerFor(id)
    const before = await stateOf(id)
    const first = await send(offer, { 'answer#0': 'Up to 70 years.' })
    expect([first.status, first.body.reason, first.body.jobStatus]).toEqual([
      422,
      'numbers',
      'open',
    ])
    const extra = await send(offer, { 'answer#0': 'Up to 7 years.', 'answer#9': 'more' })
    expect([extra.status, extra.body.reason, extra.body.jobStatus]).toEqual([
      422,
      'extra-piece',
      'failed',
    ])
    expect(await stateOf(id)).toStrictEqual(before)
    expect(await offers()).toEqual([])
    expect((await send(offer)).status).toBe(409)
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBe(
      'The automatic translation did not pass the check. Please update the text by hand.',
    )
    await publish(id, 'ro', { answer: 'Până la 8 ani.' })
    expect((await jobsOf(id))[0]).toMatchObject({ status: 'open', attempts: 0 })
    const missing = await send(await offerFor(id), {})
    expect([missing.status, missing.body.reason]).toEqual([422, 'missing-piece'])
  })

  it('a deleted document leaves no job', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    await payload.delete({ collection: 'finance-questions', id })
    made.splice(
      made.findIndex((m) => m.id === id && m.collection === 'finance-questions'),
      1,
    )
    expect(await allJobs()).toEqual([])
  })
})

/** Stored document before and after, field by field: only `changed` and `updatedAt` may differ. */
function onlyChanged(before: Doc, after: Doc, changed: string[]) {
  const [a, b] = [structuredClone(before), structuredClone(after)]
  for (const path of ['updatedAt', ...changed]) {
    const keys = path.split('.')
    const last = keys.pop()!
    const [x, y] = [a, b].map((doc) => keys.reduce((at, key) => at[key], doc as Doc))
    expect(y[last], `${path} changed`).not.toEqual(x[last])
    delete x[last]
    delete y[last]
  }
  expect(b).toStrictEqual(a)
}

describe('publishing the translation', () => {
  it.each([
    ['en', 'ro', 'Până la 7 ani.', 'Up to 7 years.'],
    ['ro', 'en', 'Up to 7 years.', 'Până la 7 ani.'],
  ])('to %s: public at once, only those fields', async (to, from, source, translation) => {
    const extra = (l: 'ro' | 'en') => ({
      practice: rt(`## ${l}\n\nText ${l}.`),
      seo: { title: `SEO ${l}`, description: `Descriere ${l}` },
    })
    const id = await question({
      ro: { ...extra('ro'), order: 7, popular: true },
      en: extra('en'),
    })
    await publish(id, from, { answer: source })
    const before = await stateOf(id)
    ok(await send(await offerFor(id), { 'answer#0': translation }))
    const after = await stateOf(id)
    onlyChanged(before.main, after.main, [`answer.${to}`])
    onlyChanged(before.version, after.version, [`answer.${to}`])
    expect(after.main._status).toBe('published')
    expect(after.version._status).toBe('published')
    expect(after.versions).toBe(before.versions + 1)
    const open = (await payload.findByID({
      collection: 'finance-questions',
      id,
      locale: to as 'ro' | 'en',
      overrideAccess: false,
    })) as unknown as Doc
    expect(open.answer).toBe(translation)
    // No job back from this publish: the row has nothing left to translate.
    expect(await summary(id)).toEqual([`${from} published answer`])
    expect((await allJobs()).length).toBe(1)
  })

  it('a credit page: lists, groups, choices and their row ids stay', async () => {
    const n = ++serial
    const created = await payload.create({
      collection: 'finance-products',
      locale: 'ro',
      draft: true,
      data: { title: 'Credit', key: `zz-tr-d${n}`, slug: `zz-tr-deplin-${n}` } as never,
    })
    const id = created.id as number
    made.push({ collection: 'finance-products', id })
    const full = (l: string) => ({
      title: `Credit ${l}`,
      answer: `Answer ${l}.`,
      fits: rt(`fits ${l}`),
      notFor: rt(`notFor ${l}`),
      finances: rt(`finances ${l}`),
      repayment: rt(`repayment ${l}`),
      risks: rt(`risks ${l}`),
      example: {
        title: `Example ${l}`,
        scenario: rt(`scenario ${l}`),
        rows: [{ label: `l ${l}`, value: '1' }],
      },
      borrowers: ['srl'],
      guarantees: [{ kind: 'crops', note: `note ${l}` }],
      documents: [{ audience: 'all', label: `doc ${l}` }],
      process: [{ title: `step ${l}`, body: `body ${l}` }],
      limits: { amountMin: 1, amountMax: 2, termMonths: 3 },
    })
    for (const locale of ['ro', 'en'] as const)
      await payload.update({
        collection: 'finance-products',
        id,
        locale,
        data: {
          ...full(locale),
          slug: `zz-tr-deplin-${locale}-${n}`,
          generateSlug: false,
          _status: 'published',
        } as never,
      })
    await publish(
      id,
      'ro',
      { answer: 'Answer ro nou.', example: { ...full('ro').example, title: 'Exemplu nou' } },
      '/finance-products',
    )
    const stored = () => stateOf(id, 'finance-products')
    const before = await stored()
    const offer = (await offers()).find((o) => o.documentId === id && o.pieces.length === 2)!
    ok(await send(offer))
    const after = await stored()
    onlyChanged(before.main, after.main, ['answer.en', 'example.title.en'])
    onlyChanged(before.version, after.version, ['answer.en', 'example.title.en'])
  })

  it('the finance pages are refreshed as after a publish by a person', async () => {
    const id = await question()
    // The collection's own hook that marks the finance tag stale, watched where Payload calls it.
    const hooks = payload.collections['finance-questions'].config.hooks.afterChange
    const at = hooks.findIndex((hook) => /revalidate.*finance/.test(String(hook)))
    expect(at).toBeGreaterThanOrEqual(0)
    const refresh = vi.spyOn(hooks, at)
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    expect(refresh).toHaveBeenCalledTimes(1)
    refresh.mockClear()
    ok(await send(await offerFor(id)))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('the activity log has the change, and the earlier text can be restored', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const { docs: versions } = await payload.findVersions({
      collection: 'finance-questions',
      where: { parent: { equals: id } },
      sort: '-updatedAt',
      limit: 1,
    })
    ok(await send(await offerFor(id), { 'answer#0': 'Up to 7 years.' }))
    const { docs: rows } = await payload.find({
      collection: 'audit-log',
      where: {
        and: [{ docId: { equals: String(id) } }, { userName: { equals: 'Traducere automată' } }],
      },
      depth: 0,
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'publish',
      section: 'finance-questions',
      locale: 'en',
      docTitle: expect.stringMatching(/^Question /),
      changes: [{ field: 'answer', before: 'Up to 5 years.', after: 'Up to 7 years.' }],
    })
    expect(rows[0].user ?? null).toBeNull()
    ok(await rest('POST', `${q}/versions/${versions[0].id}?locale=en`))
    expect((await read(id)).answer).toEqual({ ro: 'Până la 7 ani.', en: 'Up to 5 years.' })
  })

  it('a rule of the collection that fails is a failed check: counted, nothing published', async () => {
    // Published in Romanian only, so English lacks required fields the job does not touch.
    const n = ++serial
    const created = await payload.create({
      collection: 'finance-questions',
      locale: 'ro',
      data: {
        key: `zz-tr-q${n}`,
        topic: 'cost',
        product: productId,
        title: `Doar română ${n}`,
        slug: `zz-tr-doar-${n}`,
        generateSlug: false,
        answer: 'Până la 5 ani.',
        factors: [{ text: 'unu' }, { text: 'doi' }],
        _status: 'published',
      } as never,
    })
    const id = created.id as number
    made.push({ collection: 'finance-questions', id })
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const offer = await offerFor(id)
    const before = await stateOf(id)
    const first = await send(offer)
    expect([first.status, first.body.jobStatus]).toEqual([422, 'open'])
    expect(first.body.reason).toContain('field-rule title')
    expect((await jobsOf(id))[0]).toMatchObject({ status: 'open', attempts: 1 })
    const second = await send(offer)
    expect([second.status, second.body.jobStatus]).toEqual([422, 'failed'])
    expect((await jobsOf(id))[0]).toMatchObject({ status: 'failed', attempts: 2 })
    expect(await stateOf(id)).toStrictEqual(before)
    const logged = await payload.count({
      collection: 'audit-log',
      where: {
        and: [{ docId: { equals: String(id) } }, { userName: { equals: 'Traducere automată' } }],
      },
    })
    expect(logged.totalDocs).toBe(0)
  })

  it('apply:finance leaves the published translation and the staff text alone', async () => {
    await applyFinance(payload, () => {})
    // A question from the reviewed files, published in both languages.
    const { docs } = await payload.find({
      collection: 'finance-questions',
      where: { and: [{ _status: { equals: 'published' } }, { key: { not_like: 'zz' } }] },
      locale: 'all',
      pagination: false,
      depth: 0,
    })
    const seeded = (docs as unknown as Doc[]).find((d) => d.answer?.ro && d.answer?.en)!
    const id = seeded.id as number
    const original = await read(id)
    await clearJobs()
    try {
      await publish(id, 'ro', { answer: 'Text scris de echipă.' })
      ok(await send(await offerFor(id), { 'answer#0': 'Text written by the team.' }))
      await applyFinance(payload, () => {})
      expect((await read(id)).answer).toEqual({
        ro: 'Text scris de echipă.',
        en: 'Text written by the team.',
      })
    } finally {
      for (const locale of ['ro', 'en'] as const)
        await payload.update({
          collection: 'finance-questions',
          id,
          locale,
          data: { answer: original.answer[locale], _status: 'published' } as never,
        })
    }
  }, 240_000)
})

describe('the check', () => {
  const ro =
    'Din 15 mai 2026 dobânda e 10,5% pentru 1.000.000 de lei, vezi <1>aici</1> {{S1}} https://agrinvest.ro/x.'
  const en =
    'From 15 May 2026 the rate is 10.5% for 1,000,000 lei, see <1>here</1> {{S1}} https://agrinvest.ro/x.'

  it('accepts correct Romanian and English formats', () => {
    expect(checkPiece(ro, en, 'ro', 'en')).toEqual([])
    expect(checkPiece(en, ro, 'en', 'ro')).toEqual([])
    expect(
      checkPiece('Cel mult 2 milioane de euro.', 'At most EUR 2 million.', 'ro', 'en'),
    ).toEqual([])
    expect(checkPiece('Până la 31.12.2028.', 'Until 31 December 2028.', 'ro', 'en')).toEqual([])
  })

  it.each([
    ['number', '1,000,000', '100,000', 'numbers'],
    ['percent', '10.5%', '10.5', 'numbers'],
    ['currency', 'lei', 'euro', 'currency'],
    ['date', '15 May', '15 June', 'numbers'],
    ['link', '/x.', '/y.', 'links'],
    ['fact code', '{{S1}}', '{{S2}}', 'facts'],
    ['tag', '</1>', '', 'tags'],
  ])('fails on a changed %s', (_, from, to, check) => {
    expect(checkPiece(ro, en.replace(from, to), 'ro', 'en')).toContain(check)
  })
})

describe('the word "mai"', () => {
  it.each([
    ['Se recuperează în mai mulți ani.', 'It is recovered over several years.'],
    ['Banii vin din mai multe surse.', 'The money comes from several sources.'],
    ['Răspundem în mai puțin de 30 de zile.', 'We answer in less than 30 days.'],
    ['Din 5 mai mari, unul.', 'Of 5 larger ones, one.'],
    ['Se vede în mai bine de 2 ani.', 'It shows after over 2 years.'],
  ])('is no month in "%s"', (ro, en) => {
    expect(checkPiece(ro, en, 'ro', 'en')).toEqual([])
    expect(checkPiece(en, ro, 'en', 'ro')).toEqual([])
  })

  it.each([
    ['Plata se face în mai.', 'Payment is made in May.'],
    ['Plata se face în mai și iunie.', 'Payment is made in May and June.'],
    ['Plata începe din mai 2027.', 'Payment starts from May 2027.'],
    ['Termenul este 15 mai.', 'The deadline is 15 May.'],
    ['Valabil până în mai.', 'Valid until May.'],
    ['Se plătește în aprilie și mai.', 'It is paid in April and May.'],
    ['Perioada: mai-iunie.', 'Period: May-June.'],
    ['Perioada: aprilie-mai.', 'Period: April-May.'],
  ])('is the month in "%s"', (ro, en) => {
    expect(checkPiece(ro, en, 'ro', 'en')).toEqual([])
    expect(checkPiece(en, ro, 'en', 'ro')).toEqual([])
    for (const wrong of ['March', 'spring']) {
      expect(checkPiece(ro, en.replace('May', wrong), 'ro', 'en')).toContain('numbers')
      expect(checkPiece(en.replace('May', wrong), ro, 'en', 'ro')).toContain('numbers')
    }
  })
})

describe('access', () => {
  it('without a token: 404, no rows, no status line', async () => {
    const id = await question()
    vi.stubEnv('TRANSLATE_TOKEN', '')
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    expect((await GET(request('GET'))).status).toBe(404)
    expect((await POST(request('POST', '{}'))).status).toBe(404)
    expect(await allJobs()).toEqual([])
    expect(await statusLine(payload, 'finance-questions', id, 'en')).toBeNull()
    vi.stubEnv('TRANSLATE_TOKEN', 'short')
    expect((await GET(request('GET', undefined, 'Bearer short'))).status).toBe(404)
  })

  it('wrong token 401; bad and oversized bodies refused', async () => {
    for (const auth of ['', 'Bearer wrong', token]) {
      expect((await GET(request('GET', undefined, auth))).status).toBe(401)
      expect((await POST(request('POST', '{}', auth))).status).toBe(401)
    }
    expect((await POST(request('POST', 'no json'))).status).toBe(400)
    expect((await POST(request('POST', '{"id":1}'))).status).toBe(400)
    expect((await POST(request('POST', 'x'.repeat(300 * 1024)))).status).toBe(413)
  })

  it('the job list is closed to departments, read-only for the admin, and not logged', async () => {
    const id = await question()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' })
    const [job] = await jobsOf(id)
    expect((await rest('GET', '/translation-jobs', undefined, 'ifn')).status).toBe(403)
    ok(await rest('GET', '/translation-jobs'))
    expect((await rest('DELETE', `/translation-jobs/${job.id}`)).status).toBe(403)
    expect(
      (await rest('PATCH', `/translation-jobs/${job.id}`, { status: 'published' })).status,
    ).toBe(403)
    const logged = await payload.count({
      collection: 'audit-log',
      where: { section: { equals: 'translation-jobs' } },
    })
    expect(logged.totalDocs).toBe(0)
  })
})

describe('catch-up', () => {
  const run = async (query = '', who: 'admin' | 'ifn' | null = 'admin') => {
    const res = await catchup(
      new Request(`http://localhost:3100/api/translate-catchup${query}`, {
        headers: who ? { Authorization: `JWT ${session[who]}` } : {},
      }) as unknown as NextRequest,
    )
    return { status: res.status, body: (await res.json()) as Doc }
  }

  /** A credit page published in both languages. */
  async function credit() {
    const n = ++serial
    const created = await payload.create({
      collection: 'finance-products',
      locale: 'ro',
      draft: true,
      data: {
        title: 'Credit vechi',
        key: `zz-tr-c${n}`,
        slug: `zz-tr-credit-${n}`,
        generateSlug: false,
      } as never,
    })
    const id = created.id as number
    made.push({ collection: 'finance-products', id })
    const long = (answer: string) => ({
      answer,
      fits: rt('a'),
      notFor: rt('a'),
      finances: rt('a'),
      repayment: rt('a'),
      risks: rt('a'),
      example: { title: 't', scenario: rt('a'), rows: [{ label: 'l', value: '1' }] },
    })
    const write = (locale: 'ro' | 'en', data: Doc) =>
      payload.update({
        collection: 'finance-products',
        id,
        locale,
        data: { ...data, _status: 'published' } as never,
      })
    await write('ro', long('Până la 5 ani.'))
    await write('en', {
      ...long('Up to 5 years.'),
      title: 'Old credit',
      slug: `zz-tr-old-${n}`,
      generateSlug: false,
    })
    return { id, write }
  }

  /** Two results that do not pass end the job. */
  async function fail(id: number, from: 'ro' | 'en') {
    const offer = (await offers()).find((o) => o.documentId === id && o.from === from)!
    await send(offer, {})
    expect((await send(offer, {})).body.jobStatus).toBe('failed')
  }

  /** A publish that the hooks do not see. */
  async function unseen(write: () => Promise<unknown>) {
    vi.stubEnv('TRANSLATE_TOKEN', '')
    await write()
    vi.stubEnv('TRANSLATE_TOKEN', token)
  }

  type Plan = { status: number; body: Doc }
  const itemsOf = (res: Plan, id: number) =>
    (res.body.plan as Doc[]).filter(
      (p) => p.id === id && String(p.collection).startsWith('finance-'),
    )
  const confirmOf = (res: Plan) => new URL(res.body.confirm as string).search

  it('failed jobs of both collections and both languages are listed and opened again', async () => {
    const cases: {
      collection: 'finance-products' | 'finance-questions'
      id: number
      from: 'ro' | 'en'
      to: string
    }[] = []
    for (const collection of ['finance-products', 'finance-questions'] as const)
      for (const from of ['ro', 'en'] as const) {
        const id = collection === 'finance-products' ? (await credit()).id : await question()
        const answer = from === 'ro' ? 'Până la 7 ani.' : 'Up to 7 years.'
        await publish(id, from, { answer }, `/${collection}`)
        await fail(id, from)
        cases.push({ collection, id, from, to: from === 'ro' ? 'en' : 'ro' })
      }
    const draft = cases[3]
    await saveDraft(draft.id, 'ro', { answer: 'Ciornă.' })
    const rows = await allJobs()

    expect((await run('', null)).status).toBe(403)
    expect((await run('', 'ifn')).status).toBe(403)
    const plan = await run()
    for (const { collection, id, from, to } of cases)
      expect(
        (plan.body.plan as Doc[]).filter((p) => p.collection === collection && p.id === id),
      ).toEqual([
        {
          collection,
          id,
          title: expect.any(String),
          from,
          to,
          fields: ['answer'],
          failedBefore: true,
          reason: 'missing-piece',
        },
      ])
    expect((await run(confirmOf(plan), 'ifn')).status).toBe(403)
    expect(await allJobs()).toStrictEqual(rows)
    const stored = () => Promise.all(cases.map((c) => stateOf(c.id, c.collection)))
    const before = await stored()
    expect((await run(confirmOf(plan))).status).toBe(200)
    expect(await stored()).toStrictEqual(before)

    for (const { collection, id, from } of cases) {
      const [job, ...more] = await jobsOf(id, collection)
      expect(more).toEqual([])
      expect(job).toMatchObject({ source: from, status: 'open', attempts: 0, reason: null })
      expect(job.entries).toEqual(rows.find((r) => r.id === job.id)!.entries)
      expect(itemsOf(await run(), id).filter((p) => p.collection === collection)).toEqual([])
    }
    expect((await run(confirmOf(plan))).status).toBe(409)

    // The waiting draft holds its job back, as for any open one.
    expect((await offers()).filter((o) => o.documentId === draft.id && o.from === 'en')).toEqual([])
    await publish(draft.id, 'ro', { answer: 'Până la 5 ani.' })
    const open = await offers()
    for (const { collection, id, from } of cases) {
      const offer = open.find((o) => o.collection === collection && o.documentId === id)!
      expect(offer.from).toBe(from)
      ok(await send(offer))
    }
  }, 240_000)

  it('a failed job without remaining work, or of a hidden document, is not listed', async () => {
    const written = await question()
    const hidden = await question()
    for (const id of [written, hidden]) {
      await publish(id, 'ro', { answer: 'Până la 7 ani.' })
      await fail(id, 'ro')
    }
    await unseen(() => publish(written, 'en', { answer: 'Up to 7 years.' }))
    await unseen(async () => ok(await rest('PATCH', `${q}/${hidden}`, { _status: 'draft' })))
    expect(await summary(written)).toEqual(['ro failed answer'])
    expect(await summary(hidden)).toEqual(['ro failed answer'])
    const plan = await run()
    expect(itemsOf(plan, written)).toEqual([])
    expect(itemsOf(plan, hidden)).toEqual([])
  })

  it('failed and new fields of one document share its row; a changed plan is refused', async () => {
    const { id, write } = await credit()
    await publish(id, 'ro', { answer: 'Până la 7 ani.' }, '/finance-products')
    await fail(id, 'ro')
    await unseen(() => write('ro', { fits: rt('b') }))
    const plan = await run()
    expect(itemsOf(plan, id)).toEqual([
      expect.objectContaining({
        from: 'ro',
        to: 'en',
        fields: ['answer', 'fits'],
        failedBefore: true,
        reason: 'missing-piece',
      }),
    ])

    await unseen(() => write('ro', { answer: 'Până la 8 ani.' }))
    const changed = await run(confirmOf(plan))
    expect(changed.status).toBe(409)
    expect(itemsOf(changed, id)).toEqual(itemsOf(plan, id))
    expect(await summary(id, 'finance-products')).toEqual(['ro failed answer'])

    expect((await run(confirmOf(changed))).status).toBe(200)
    expect(await summary(id, 'finance-products')).toEqual(['ro open answer fits'])
    expect((await jobsOf(id, 'finance-products'))[0]).toMatchObject({ attempts: 0, reason: null })
    expect(itemsOf(await run(), id)).toEqual([])
    expect((await run(confirmOf(changed))).status).toBe(409)
    const offer = await offerFor(id)
    expect(offer.pieces.map((p) => p.source).join(' ')).toContain('Până la 8 ani.')
    ok(await send(offer))
  }, 240_000)

  it('lists what is stale, creates it on confirmation, and nothing the second time', async () => {
    const { id, write } = await credit()
    await write('ro', { answer: 'Până la 7 ani.' })

    expect((await run('', null)).status).toBe(403)
    expect((await run('', 'ifn')).status).toBe(403)
    const plan = await run()
    expect(plan.status).toBe(200)
    const mine = (plan.body.plan as Doc[]).filter((p) => p.id === id)
    expect(plan.body.note).toEqual({
      ro: 'Dacă deschideți adresa din «confirm», aceste texte se traduc automat și se publică direct pe site, fără altă confirmare.',
      en: 'If you open the address in "confirm", these texts are translated automatically and published on the site directly, without another confirmation.',
    })
    expect(mine).toEqual([
      {
        collection: 'finance-products',
        id,
        title: 'Credit vechi',
        from: 'ro',
        to: 'en',
        fields: ['answer'],
        failedBefore: false,
      },
    ])
    expect(await allJobs()).toEqual([])
    expect((await run('?confirm=0000')).status).toBe(409)
    expect(await allJobs()).toEqual([])

    const confirm = new URL(plan.body.confirm as string).search
    expect((await run(confirm, 'ifn')).status).toBe(403)
    const done = await run(confirm)
    expect(done.status).toBe(200)
    expect(await summary(id, 'finance-products')).toEqual(['ro open answer'])
    const offer = (await offers()).find(
      (o) => o.collection === 'finance-products' && o.documentId === id,
    )
    expect(offer!.pieces[0]).toMatchObject({
      previousSource: 'Până la 5 ani.',
      current: 'Up to 5 years.',
    })

    const again = await run()
    expect((again.body.plan as Doc[]).filter((p) => p.id === id)).toEqual([])
    const jobs = (await allJobs()).length
    expect((await run(confirm)).status).toBe(409)
    expect((await allJobs()).length).toBe(jobs)

    // A mark is no queued work: a Romanian change the hooks missed is found, and stays marked.
    ok(await send(offer!))
    // Romanian that the system translated from English is not queued back to English.
    await publish(id, 'en', { title: 'Old credit, renamed' }, '/finance-products')
    ok(await send((await offers()).find((o) => o.documentId === id && o.from === 'en')!))
    expect(((await run()).body.plan as Doc[]).filter((p) => p.id === id)).toEqual([])
    vi.stubEnv('TRANSLATE_TOKEN', '')
    await publish(id, 'ro', { answer: 'Până la 9 ani.' }, '/finance-products')
    vi.stubEnv('TRANSLATE_TOKEN', token)
    const later = await run()
    expect((later.body.plan as Doc[]).find((p) => p.id === id)).toMatchObject({
      fields: ['answer'],
    })
    ok(await run(new URL(later.body.confirm as string).search))
    const [queued] = (await jobsOf(id, 'finance-products')).filter((j) => j.source === 'ro')
    expect(queued.entries).toEqual([expect.objectContaining({ path: 'answer', machine: true })])
  }, 240_000)

  it('no deploy step or schedule calls it', () => {
    const files = ['vercel.json', 'package.json']
    for (const dir of ['scripts/deploy', '.github/workflows'])
      for (const name of readdirSync(resolve(process.cwd(), dir))) files.push(`${dir}/${name}`)
    for (const file of files)
      expect(readFileSync(resolve(process.cwd(), file), 'utf8'), file).not.toContain('translate')
  })
})
