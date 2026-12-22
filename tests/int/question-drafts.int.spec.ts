import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { applyFinance } from '../../scripts/finance/apply'
import { contentErrors, loadFinanceFiles } from '../../scripts/finance/gate'
import { offerKey, proposeQuestions } from '../../scripts/finance/propose'
import { productFile, proposedQuestionFile, questionFile } from '../../scripts/finance/schema'

/**
 * New question texts reach the panel as unpublished drafts, once. Each case runs the two deploy
 * steps in their order (`apply:finance`, then `propose:finance-questions`) on its own throw-away
 * question (`zz-offer-*`).
 */
const product = 'zz-offer-product'
const OLD = 'Răspunsul vechi, publicat.'
const NEW = 'Răspunsul nou, propus.'

const productSide = (l: string) => ({
  title: `Produs de test ${l}`,
  slug: `zz-offer-${l}`,
  answer: 'Răspuns.',
  fits: 'Pentru fermieri.',
  notFor: 'Nu pentru toți.',
  finances: 'Finanțează ceva.',
  repayment: 'Rate după recoltă.',
  example: { title: 'Exemplu', scenario: 'O fermă.', rows: [{ label: 'Sumă', value: '100' }] },
  risks: 'Riscuri.',
  guarantees: [{ kind: 'machinery' as const, note: 'Utilajul.' }],
  documents: [{ audience: 'all' as const, label: 'Act de identitate' }],
  process: [{ title: 'Cerere', body: 'Trimiți cererea.' }],
  seo: { title: 'Titlu de test pentru pagină', description: 'Descriere de test.' },
})

const text = (key: string, l: string, answer: string) => ({
  title: `Întrebare ${key} ${l}?`,
  slug: `${key}-${l}`,
  answer,
  factors: ['primul lucru', 'al doilea lucru'],
  practice: 'Un **exemplu** cu [o legătură](/finantare).',
  seo: { title: `Titlu ${key} ${l}`, description: `Descriere. ${answer}` },
})

const question = (key: string, answer: string) =>
  questionFile.parse({
    key,
    topic: 'cost',
    product,
    sources: [{ title: 'Sursă', url: 'https://example.com/q', retrieved: '2026-11-05' }],
    text: { ro: text(key, 'ro', answer), en: text(key, 'en', 'Answer.') },
  })

describe('new question texts as drafts', () => {
  let payload: Payload
  let dir: string
  let staff: never
  let lines: string[] = []
  const keys: string[] = []

  const put = (folder: string, key: string, data: unknown) =>
    writeFileSync(join(dir, folder, `${key}.json`), JSON.stringify(data))
  const propose = (key: string, answer = NEW) =>
    put(
      'proposed-questions',
      key,
      proposedQuestionFile.parse({ key, text: { ro: text(key, 'ro', answer) } }),
    )
  const apply = () => applyFinance(payload, (s) => lines.push(s), dir)
  const offer = () => proposeQuestions(payload, (s) => lines.push(s), dir)
  /** What a deploy runs, in its order. */
  const deploy = async () => {
    lines = []
    const report = await apply()
    const results = await offer()
    return { report, results }
  }
  /** A published question with the old text, then the files of the new deploy. */
  const setUp = async (name: string) => {
    const key = `zz-offer-${name}`
    keys.push(key)
    put('questions', key, question(key, OLD))
    await apply()
    propose(key)
    return key
  }

  const doc = async (key: string, draft: boolean, locale: 'ro' | 'en' | 'all' = 'ro') =>
    (
      await payload.find({
        collection: 'finance-questions',
        where: { key: { equals: key } },
        locale: locale as never,
        depth: 0,
        draft,
      })
    ).docs[0]!
  const live = (key: string) => doc(key, false, 'all')
  const versions = async (key: string) =>
    (
      await payload.countVersions({
        collection: 'finance-questions',
        where: { parent: { equals: (await doc(key, true)).id } },
      })
    ).totalDocs
  /** A save from the panel by a finance department account. */
  const staffSave = async (key: string, data: object, draft = false, locale: 'ro' | 'en' = 'ro') =>
    payload.update({
      collection: 'finance-questions',
      id: (await doc(key, true)).id,
      locale,
      data: data as never,
      draft,
      user: staff,
      overrideAccess: false,
    })
  const publish = async (key: string, data: object = {}) =>
    staffSave(key, { ...data, _status: 'published' })
  /** "Revert to published" as the panel does it: the public document is read and saved again. */
  const discard = async (key: string, locale: 'ro' | 'en' = 'ro') => {
    const published = await payload.findByID({
      collection: 'finance-questions',
      id: (await doc(key, true)).id,
      locale,
      fallbackLocale: false,
      depth: 0,
      user: staff,
      overrideAccess: false,
    })
    await staffSave(key, published, false, locale)
  }
  const conflicts = (report: Awaited<ReturnType<typeof apply>>, key: string) =>
    report.questions.find((q) => q.key === key)!.conflicts

  const cleanup = async () => {
    await payload.delete({ collection: 'finance-questions', where: { key: { like: 'zz-offer' } } })
    await payload.delete({ collection: 'finance-products', where: { key: { equals: product } } })
    await payload.delete({ collection: 'users', where: { email: { like: 'zz-offer' } } })
    for (const key of keys) await payload.kv.delete(offerKey(key))
  }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await cleanup()
    // A mark left by an earlier, interrupted run would hide a draft.
    for (const k of await payload.kv.keys())
      if (k.startsWith(offerKey('zz-offer'))) await payload.kv.delete(k)
    dir = mkdtempSync(join(tmpdir(), 'question-drafts-'))
    for (const folder of ['products', 'questions', 'proposed-questions'])
      mkdirSync(join(dir, folder))
    put(
      'products',
      product,
      productFile.parse({
        key: product,
        borrowers: ['srl'],
        sources: [{ title: 'Sursă', url: 'https://example.com/a', retrieved: '2026-11-05' }],
        text: { ro: productSide('ro'), en: productSide('en') },
      }),
    )
    const user = await payload.create({
      collection: 'users',
      data: {
        email: `zz-offer-${Date.now()}@example.invalid`,
        password: 'zz-local-test-only-1',
        roles: ['ifn'],
        name: 'Zz offer',
      } as never,
    })
    staff = { ...user, collection: 'users' } as never
  })
  afterAll(async () => {
    await cleanup()
    rmSync(dir, { recursive: true, force: true })
  })

  it('first run saves a draft and leaves the published row exactly as it was', async () => {
    const key = await setUp('first')
    const before = await live(key)
    const { results } = await deploy()
    expect(results[key]).toBe('drafted')
    expect(await live(key)).toEqual(before)

    const draft = await doc(key, true, 'all')
    expect(draft).toMatchObject({
      _status: 'draft',
      answer: { ro: NEW, en: 'Answer.' },
      slug: { ro: `${key}-ro`, en: `${key}-en` },
      order: before.order,
      sources: before.sources,
    })
    // The finance department sees it in the panel; a visitor does not.
    const asStaff = await payload.find({
      collection: 'finance-questions',
      where: { key: { equals: key } },
      locale: 'ro',
      draft: true,
      user: staff,
      overrideAccess: false,
    })
    expect(asStaff.docs[0]).toMatchObject({ _status: 'draft', answer: NEW })
    const asVisitor = await payload.find({
      collection: 'finance-questions',
      where: { key: { equals: key } },
      locale: 'ro',
      draft: true,
      overrideAccess: false,
    })
    expect(JSON.stringify(asVisitor.docs)).not.toContain(NEW)
  })

  it('a second deploy changes nothing and reports no conflict', async () => {
    const key = await setUp('second')
    await deploy()
    const [published, count] = [await live(key), await versions(key)]
    const { results, report } = await deploy()
    expect(results[key]).toBe('offered')
    expect(conflicts(report, key)).toEqual([])
    expect(lines.join('\n')).not.toContain(key)
    expect(await live(key)).toEqual(published)
    expect(await versions(key)).toBe(count)
    expect(await doc(key, true)).toMatchObject({ _status: 'draft', answer: NEW })
  })

  it('leaves a question whose text staff edited, and lists it', async () => {
    const key = await setUp('edited')
    await publish(key, { answer: 'Textul echipei.' })
    const before = await live(key)
    const { results } = await deploy()
    expect(results[key]).toBe('edited')
    expect(lines.join('\n')).toContain(`${key}: no draft, the published text is not`)
    expect(await live(key)).toEqual(before)
    expect(await doc(key, true)).toMatchObject({ _status: 'published', answer: 'Textul echipei.' })
  })

  it('offers the draft when staff changed only another field, and keeps their change', async () => {
    const key = await setUp('other-field')
    await publish(key, { order: 7 })
    const { results } = await deploy()
    expect(results[key]).toBe('drafted')
    expect(await doc(key, true)).toMatchObject({ _status: 'draft', order: 7, answer: NEW })
    expect(await live(key)).toMatchObject({ order: 7, answer: { ro: OLD } })
  })

  it('leaves a waiting draft alone and offers the text only after it is discarded', async () => {
    const key = await setUp('waiting')
    await staffSave(key, { answer: 'Ciorna echipei.' }, true)
    const before = await live(key)
    expect((await deploy()).results[key]).toBe('waiting-draft')
    expect(lines.join('\n')).toContain(`${key}: no draft, another unpublished draft`)
    expect(await live(key)).toEqual(before)
    expect(await doc(key, true)).toMatchObject({ _status: 'draft', answer: 'Ciorna echipei.' })

    await discard(key)
    expect((await deploy()).results[key]).toBe('drafted')
    expect(await doc(key, true)).toMatchObject({ _status: 'draft', answer: NEW })
  })

  it('a database that already publishes the new text keeps it and gets no draft', async () => {
    // What the earlier preview deploy did: it published the new text and recorded it.
    const key = 'zz-offer-preview'
    keys.push(key)
    put('questions', key, question(key, NEW))
    await apply()
    put('questions', key, question(key, OLD))
    propose(key)

    for (const expected of ['current', 'offered']) {
      const { results, report } = await deploy()
      expect(results[key]).toBe(expected)
      expect(conflicts(report, key)).toEqual([])
      expect(await live(key)).toMatchObject({ _status: 'published', answer: { ro: NEW } })
      expect(await doc(key, true)).toMatchObject({ _status: 'published', answer: NEW })
    }
    // Still safe once the proposed file is gone: the ledger now records the baseline.
    rmSync(join(dir, 'proposed-questions', `${key}.json`))
    await apply()
    expect(await live(key)).toMatchObject({ answer: { ro: NEW } })
  })

  it('a published draft stays published on the next deploys', async () => {
    const key = await setUp('published')
    await deploy()
    await publish(key)
    const before = await live(key)
    expect(before).toMatchObject({ _status: 'published', answer: { ro: NEW } })
    const { results, report } = await deploy()
    await deploy()
    expect(results[key]).toBe('offered')
    expect(conflicts(report, key)).toEqual([])
    expect(await live(key)).toEqual(before)
    expect(await doc(key, true)).toMatchObject({ _status: 'published' })
  })

  it('a draft staff changed stays as they left it, before and after they publish', async () => {
    const key = await setUp('changed')
    await deploy()
    await staffSave(key, { answer: 'Varianta lui Andra.' }, true)
    const before = await live(key)
    expect((await deploy()).results[key]).toBe('offered')
    expect(await live(key)).toEqual(before)
    expect(await doc(key, true)).toMatchObject({ _status: 'draft', answer: 'Varianta lui Andra.' })

    await publish(key)
    await deploy()
    expect(await doc(key, true)).toMatchObject({
      _status: 'published',
      answer: 'Varianta lui Andra.',
    })
  })

  it('a discarded draft is not made again, even after old versions are pruned', async () => {
    const key = await setUp('discarded')
    await deploy()
    await discard(key)
    expect(await doc(key, true)).toMatchObject({ _status: 'published', answer: OLD })
    expect((await deploy()).results[key]).toBe('offered')
    expect(await doc(key, true)).toMatchObject({ _status: 'published', answer: OLD })

    // More saves than `maxPerDoc`, so the offered draft is no longer among the versions.
    for (let i = 0; i < 25; i++) await publish(key, { order: 100 + i })
    expect(await versions(key)).toBeLessThanOrEqual(21)
    expect((await deploy()).results[key]).toBe('offered')
    expect(await doc(key, true)).toMatchObject({ _status: 'published', answer: OLD })
  })

  it('one failing question stops neither the others nor the run', async () => {
    const bad = await setUp('failing')
    const good = await setUp('following')
    const { id } = await doc(bad, true)
    const update = payload.update.bind(payload)
    const spy = vi.spyOn(payload, 'update').mockImplementation(((args: { id?: unknown }) => {
      if (args.id === id) throw new Error('test failure')
      return update(args as never)
    }) as never)
    lines = []
    const results = await offer()
    spy.mockRestore()
    expect(results).toMatchObject({ [bad]: 'failed', [good]: 'drafted' })
    expect(lines.join('\n')).toContain(`${bad}: no draft, test failure`)
    // It was not marked as offered, so the next run offers it.
    expect((await offer())[bad]).toBe('drafted')
  })
})

describe('the proposed question files', () => {
  const read = (folder: string) => loadFinanceFiles(join(process.cwd(), 'data', folder))

  it('each replaces a published baseline, keeps its address and passes the content gate', () => {
    const all = read('finance')
    const names = readdirSync(join(process.cwd(), 'data/finance/proposed-questions'))
    expect(names.length).toBeGreaterThan(0)
    const merged = new Map(all.map((f) => [`${f.kind}/${f.key}`, f]))
    for (const name of names) {
      const file = proposedQuestionFile.parse(
        JSON.parse(
          readFileSync(join(process.cwd(), 'data/finance/proposed-questions', name), 'utf8'),
        ),
      )
      expect(`${file.key}.json`).toBe(name)
      const base = merged.get(`question/${file.key}`)!
      for (const l of ['ro', 'en'] as const) {
        const next = file.text[l]
        if (!next) continue
        expect(next.slug).toBe(base.text[l].slug)
        expect(next).not.toEqual(base.text[l])
        base.text = { ...base.text, [l]: next }
      }
      expect(JSON.stringify(file)).not.toMatch(/[ŞşŢţ]/)
    }
    expect(contentErrors([...merged.values()])).toEqual([])
  })
})
