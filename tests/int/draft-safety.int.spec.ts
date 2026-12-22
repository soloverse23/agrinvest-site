import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyFinance } from '../../scripts/finance/apply'
import { applyRedesign } from '../../scripts/redesign/apply'
import { productFile } from '../../scripts/finance/schema'
import { applyCategoryIcons, seedIcons } from '../../scripts/shop-redesign/apply'

/**
 * Deploy steps and unpublished drafts: a published document with a newer draft is left exactly
 * as it is (public page, draft and ledger), and the next deploy catches up once staff have
 * published or discarded the draft. Uses a throw-away product (`zz-draft-*`) and the hub page.
 */
const key = 'zz-draft-product'
const context = { skipChildren: true }

const side = (l: string, answer: string) => ({
  title: `Produs de test ${l}`,
  slug: `zz-draft-${l}`,
  answer,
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

const file = (ro: string) =>
  productFile.parse({
    key,
    order: 5,
    borrowers: ['srl'],
    sources: [{ title: 'Sursă', url: 'https://example.com/a', retrieved: '2026-11-05' }],
    text: { ro: side('ro', ro), en: side('en', 'Answer.') },
  })

const hubFile = (summary: string) => {
  const text = (l: string) => ({
    title: `Hub ${l}`,
    summary: `${summary} ${l}`,
    seo: { title: 'Titlu de test pentru hub', description: 'Descriere.' },
  })
  return { text: { ro: text('ro'), en: text('en') } }
}

describe('deploy steps and unpublished drafts', () => {
  let payload: Payload
  let dir: string
  let lines: string[] = []
  const run = () => {
    lines = []
    return applyFinance(payload, (s) => lines.push(s), dir)
  }
  const write = (ro: string) =>
    writeFileSync(join(dir, 'products', `${key}.json`), JSON.stringify(file(ro)))
  const product = async (draft: boolean) =>
    (
      await payload.find({
        collection: 'finance-products',
        where: { key: { equals: key } },
        locale: 'ro',
        depth: 0,
        draft,
      })
    ).docs[0]
  const saveDraft = async (data: object) =>
    payload.update({
      collection: 'finance-products',
      id: (await product(true)).id,
      locale: 'ro',
      data: data as never,
      draft: true,
      context,
    })
  const publish = async (data: object = {}) =>
    payload.update({
      collection: 'finance-products',
      id: (await product(true)).id,
      locale: 'ro',
      data: { ...data, _status: 'published' } as never,
      context,
    })
  const cleanup = () =>
    payload.delete({ collection: 'finance-products', where: { key: { equals: key } } })

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    dir = mkdtempSync(join(tmpdir(), 'draft-safety-'))
    mkdirSync(join(dir, 'products'))
    await cleanup()
    write('Primul răspuns.')
    await run()
  })
  afterAll(async () => {
    await cleanup()
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes nothing while a draft is pending, and says so', async () => {
    // Staff change something else than the group the file is about to change.
    await saveDraft({ order: 99 })
    const before = await product(true)
    write('Al doilea răspuns.')
    const report = await run()
    const r = report.products.find((p) => p.key === key)!
    expect(r).toMatchObject({ held: true, written: [] })
    expect(lines.join('\n')).toContain(`${key}: NOT updated (text.ro)`)
    expect(await product(false)).toMatchObject({ _status: 'published', answer: 'Primul răspuns.' })
    const after = await product(true)
    expect(after).toMatchObject({ _status: 'draft', order: 99, answer: 'Primul răspuns.' })
    expect(after.enrichment).toEqual(before.enrichment)
  })

  it('catches up once the draft is published', async () => {
    await publish()
    await run()
    expect(await product(false)).toMatchObject({
      _status: 'published',
      order: 99,
      answer: 'Al doilea răspuns.',
    })
  })

  it('catches up once the draft is discarded', async () => {
    await saveDraft({ order: 7 })
    write('Al treilea răspuns.')
    await run()
    // "Revert to published" saves the public document again.
    const { answer, order } = await product(false)
    await publish({ answer, order })
    await run()
    expect(await product(false)).toMatchObject({ order: 99, answer: 'Al treilea răspuns.' })
  })

  it('still updates a document that was never published', async () => {
    await cleanup()
    write('Primul răspuns.')
    await run()
    await payload.update({
      collection: 'finance-products',
      id: (await product(true)).id,
      data: { _status: 'draft' } as never,
      context,
    })
    write('Alt răspuns.')
    const report = await run()
    expect(report.products.find((p) => p.key === key)!.held).toBeUndefined()
    expect(await product(true)).toMatchObject({ _status: 'draft', answer: 'Alt răspuns.' })
  })

  describe('the hub page', () => {
    const page = async (draft: boolean, locale: 'ro' | 'en' = 'ro') =>
      (
        await payload.find({
          collection: 'pages',
          where: { slug: { equals: locale === 'ro' ? 'finantare' : 'financing' } },
          locale,
          depth: 0,
          draft,
        })
      ).docs[0]
    let saved: Record<'ro' | 'en', Awaited<ReturnType<typeof page>>>

    beforeAll(async () => {
      saved = { ro: await page(true), en: await page(true, 'en') }
    })
    afterAll(async () => {
      rmSync(join(dir, 'hub.json'), { force: true })
      // Other test files read this page.
      for (const locale of ['ro', 'en'] as const) {
        const { id, title, slug, summary, layout, faq, seo, enrichment } = saved[locale]
        await payload.update({
          collection: 'pages',
          id,
          locale,
          data: {
            ...{ title, slug, summary, layout, faq, seo, enrichment },
            generateSlug: false,
            _status: 'published',
          } as never,
          context,
        })
      }
    })

    it('stays published and unchanged while a draft is pending', async () => {
      const { id } = await page(false)
      await payload.update({
        collection: 'pages',
        id,
        locale: 'ro',
        data: { title: 'Titlu în lucru', slug: 'finantare', generateSlug: false } as never,
        draft: true,
        context,
      })
      const live = await page(false)
      writeFileSync(join(dir, 'hub.json'), JSON.stringify(hubFile('Rezumat nou')))
      const report = await run()
      expect(report.hub).toMatchObject({ held: true, written: [] })
      expect(await page(false)).toMatchObject({
        _status: 'published',
        title: live.title,
        summary: live.summary,
      })
      expect(await page(true)).toMatchObject({ _status: 'draft', title: 'Titlu în lucru' })
    })
  })

  describe('the home page redesign', () => {
    it('keeps a draft that takes the slides out of the hero', async () => {
      const { docs } = await payload.find({
        collection: 'pages',
        where: { isHome: { equals: true } },
        locale: 'ro',
        depth: 0,
      })
      const home = docs[0]!
      const { id, slug, layout } = home
      const update = (data: object, draft = false) =>
        payload.update({
          collection: 'pages',
          id,
          locale: 'ro',
          data: { ...data, slug, generateSlug: false } as never,
          draft,
          context,
        })
      const hero = async (draft: boolean) => {
        const doc = await payload.findByID({
          collection: 'pages',
          id,
          locale: 'ro',
          depth: 0,
          draft,
        })
        return doc.layout?.find((b) => b.blockType === 'hero') as { title?: string | null }
      }
      const mine = layout?.map((b) =>
        b.blockType === 'hero' ? { ...b, slides: [], title: 'Titlu în lucru' } : b,
      )
      try {
        await update({ layout: mine }, true)
        await applyRedesign(payload, () => {})
        expect((await hero(true)).title).toBe('Titlu în lucru')
      } finally {
        await update({ layout, _status: 'published' })
      }
    })
  })

  describe('category icons', () => {
    it('leaves a category with a pending draft published', async () => {
      const { docs } = await payload.find({
        collection: 'categories',
        locale: 'ro',
        depth: 0,
        pagination: false,
      })
      const doc = docs.find((d) => d.slug && seedIcons[d.slug] && d._status === 'published')!
      const update = (data: object, draft = false) =>
        payload.update({
          collection: 'categories',
          id: doc.id,
          locale: 'ro',
          data: { ...data, slug: doc.slug, generateSlug: false } as never,
          draft,
          context,
        })
      const read = (draft: boolean) =>
        payload.findByID({ collection: 'categories', id: doc.id, locale: 'ro', depth: 0, draft })
      try {
        await update({ icon: null }, true)
        await applyCategoryIcons(payload, () => {})
        expect((await read(false))._status).toBe('published')
        expect(await read(true)).toMatchObject({ _status: 'draft', icon: null })
      } finally {
        await update({ icon: doc.icon, _status: 'published' })
      }
    })
  })
})
