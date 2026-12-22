// @vitest-environment node
import config from '@payload-config'
import { createLocalReq, getPayload, logoutOperation, type Payload } from 'payload'
import type { ReactNode } from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewBar } from '@/components/PreviewBar'
import { listFinanceProducts, listQuestions, getFinanceProduct } from '@/lib/content/finance'
import { getPage, getPageForView, listPages } from '@/lib/content/pages'
import { draftRows, findDrafts } from '@/lib/panel/drafts'
import { guideForView, productForView, questionForView } from '@/lib/preview/finance'

/**
 * "Previzualizare" (Phase 9): a saved draft on its site page, for the account that may edit it
 * and nobody else. Next's request APIs are stood in for: a draft-mode flag, the request's
 * cookie, and a data cache that behaves as `unstable_cache` does (kept between requests,
 * skipped in draft mode).
 */
const next = vi.hoisted(() => ({ draft: false, cookie: '', cache: new Map<string, unknown>() }))

vi.mock('next/headers', () => ({
  draftMode: async () => ({
    isEnabled: next.draft,
    enable: () => (next.draft = true),
    disable: () => (next.draft = false),
  }),
  headers: async () => new Headers(next.cookie ? { cookie: next.cookie } : {}),
}))
vi.mock('next/cache', () => ({
  revalidateTag: () => {},
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>, keys: string[]) =>
    async (...args: unknown[]) => {
      if (next.draft) return fn(...args)
      const key = JSON.stringify([keys, args])
      if (!next.cache.has(key)) next.cache.set(key, await fn(...args))
      return next.cache.get(key)
    },
}))

const SECRET = 'ZZ-DRAFT-TEXT'
const stamp = Date.now()
const password = 'zz-local-test-only-1'
const context = { skipChildren: true }

type Account = { id: number; cookie: string; user: never }
let payload: Payload
const accounts: Record<string, Account> = {}
const made: { collection: never; id: number }[] = []

async function account(key: string, roles: string[]): Promise<Account> {
  const email = `zz-preview-${key}-${stamp}@example.invalid`
  const user = await payload.create({
    collection: 'users',
    data: { email, password, roles, name: `Zz ${key} ${stamp}` } as never,
  })
  const { token } = await payload.login({ collection: 'users', data: { email, password } })
  return (accounts[key] = {
    id: user.id,
    cookie: `payload-token=${token}`,
    user: { ...user, collection: 'users' } as never,
  })
}

/** The next page view: in draft mode or not, with that account's cookie or none. */
const view = (who?: string, draft = true) => {
  next.draft = draft
  next.cookie = who ? accounts[who].cookie : ''
}
const who = (key: string) => ({ payload, user: accounts[key].user })

const byPath = async (collection: 'pages', path: string) =>
  (
    await payload.find({
      collection,
      where: { path: { equals: path } },
      locale: 'ro',
      depth: 0,
    })
  ).docs[0]

/** The elements of a rendered tree, without running the components. */
function elements(node: ReactNode): { type: unknown; props: Record<string, unknown> }[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const element = node as unknown as { type: unknown; props: Record<string, ReactNode> }
  return [element as never, ...Object.values(element.props).flatMap(elements)]
}

let product: { id: number; slug: string; title: string; parentSlug: string | null }
let child: { id: number; slug: string; parentSlug: string }
let page: { id: number; title: string }
let fresh: { question: number; guide: number; product: number }

const newDraft = async (collection: string, data: object) => {
  const doc = await payload.create({
    collection: collection as never,
    data: data as never,
    draft: true,
    locale: 'ro',
    context,
  })
  made.push({ collection: collection as never, id: (doc as { id: number }).id })
  return (doc as { id: number }).id
}

const published = async (collection: never, id: number, locale: 'ro' | 'en' = 'ro') =>
  (await payload.findByID({ collection, id, locale, depth: 0, draft: false })) as unknown as Record<
    string,
    unknown
  >

/** Saves a draft as that account would from the panel, so the log records who. */
const saveAs = (key: string | null, collection: string, id: number, data: object, locale = 'ro') =>
  payload.update({
    collection: collection as never,
    id,
    data: data as never,
    draft: true,
    locale: locale as 'ro',
    context,
    ...(key ? { user: accounts[key].user, overrideAccess: false } : {}),
  })

describe('preview of a saved draft', () => {
  beforeAll(async () => {
    payload = await getPayload({ config })
    await account('admin', ['admin'])
    await account('ifn', ['ifn'])
    await account('ifn2', ['ifn'])
    await account('silozuri', ['silozuri'])
    await account('motorina', ['motorina'])
    await account('norole', [])

    view(undefined, false)
    const cards = await listFinanceProducts('ro')
    const top = cards.find((p) => !p.parentSlug && cards.some((c) => c.parentSlug === p.slug))!
    const under = cards.find((p) => p.parentSlug === top.slug)!
    product = top
    child = under as typeof child
    const stored = await byPath('pages', '/depozitare')
    page = { id: stored.id, title: stored.title }
    next.cache.clear()

    await saveAs('ifn', 'finance-products', product.id, { title: `${SECRET} product` })
    await saveAs('silozuri', 'pages', page.id, { title: `${SECRET} page` })
    fresh = {
      question: await newDraft('finance-questions', {
        title: `${SECRET} question`,
        key: `zz-q-${stamp}`,
        slug: `zz-q-${stamp}`,
        topic: 'cost',
        product: product.id,
        answer: `${SECRET} answer`,
      }),
      guide: await newDraft('guides', {
        title: `${SECRET} guide`,
        key: `zz-g-${stamp}`,
        slug: `zz-g-${stamp}`,
        section: 'finantare',
      }),
      product: await newDraft('finance-products', {
        title: `${SECRET} new child`,
        key: `zz-p-${stamp}`,
        slug: `zz-p-${stamp}`,
        parent: product.id,
      }),
    }
  })

  beforeEach(() => view(undefined, false))

  afterAll(async () => {
    for (const { collection, id } of made) await payload.delete({ collection, id, context })
    for (const [collection, id, title] of [
      ['finance-products', product.id, product.title],
      ['pages', page.id, page.title],
    ] as const)
      await payload.update({
        collection,
        id,
        data: { title, _status: 'published' },
        locale: 'ro',
        context,
      })
    for (const { id } of Object.values(accounts)) await payload.delete({ collection: 'users', id })
  })

  const preview = async (query: string, key?: string) => {
    const { GET } = await import('@/app/(frontend)/next/preview/route')
    view(key, false)
    const request = new Request(`http://site.invalid/next/preview?${query}`, {
      headers: key ? { cookie: accounts[key].cookie } : {},
    })
    try {
      const response = await GET(request)
      return { status: response.status, to: '', body: await response.text(), on: next.draft }
    } catch (error) {
      const digest = (error as { digest?: string }).digest ?? ''
      if (!digest.startsWith('NEXT_REDIRECT')) throw error
      return { status: 307, to: digest.split(';')[2], body: '', on: next.draft }
    }
  }

  it('links a preview from the list of drafts, only where a page can show it', async () => {
    const rows = await draftRows(
      who('ifn'),
      (await findDrafts(who('ifn'), 500))!.changed.docs,
      true,
      'ro',
    )
    expect(rows.find((r) => r.key === `finance-products-${product.id}`)?.preview).toBe(
      `/next/preview?collection=finance-products&id=${product.id}&locale=ro`,
    )
    for (const slug of ['pages', 'finance-products', 'finance-questions', 'guides'] as const) {
      const { preview: link } = payload.collections[slug].config.admin
      const url = await link!({ id: 7, section: 'finantare' }, { locale: 'en' } as never)
      expect(url).toBe(`/next/preview?collection=${slug}&id=7&locale=en`)
    }
    const { preview: link } = payload.collections.guides.config.admin
    expect(await link!({ id: 7, section: 'ghiduri' }, { locale: 'ro' } as never)).toBeNull()
  })

  it('turns preview on only for an account that may edit the document, at its address', async () => {
    const query = `collection=finance-products&id=${product.id}&locale=ro`
    for (const key of [undefined, 'norole', 'silozuri', 'motorina']) {
      const refused = await preview(query, key)
      expect([refused.status, refused.on]).toEqual([403, false])
    }
    const mine = await preview(`${query}&path=//evil.invalid&url=https://evil.invalid`, 'ifn')
    expect([mine.to, mine.on]).toEqual([`/finantare/${product.slug}`, true])
    expect((await preview(`collection=finance-products&id=${child.id}`, 'ifn')).to).toBe(
      `/finantare/${child.parentSlug}/${child.slug}`,
    )
    expect((await preview(`collection=finance-products&id=${fresh.product}`, 'ifn')).to).toBe(
      `/finantare/${product.slug}/zz-p-${stamp}`,
    )
    expect((await preview(`collection=finance-questions&id=${fresh.question}`, 'ifn')).to).toBe(
      `/finantare/intrebari/zz-q-${stamp}`,
    )
    expect((await preview(`collection=guides&id=${fresh.guide}`, 'ifn')).to).toBe(
      `/finantare/ghiduri/zz-g-${stamp}`,
    )
    expect((await preview(`collection=pages&id=${page.id}&locale=ro`, 'silozuri')).to).toBe(
      '/depozitare',
    )
    expect((await preview(`collection=users&id=${accounts.ifn.id}`, 'admin')).status).toBe(400)
    expect((await preview(`collection=finance-products&id=x`, 'admin')).status).toBe(400)
  })

  it('says so when there is no English version', async () => {
    const answer = await preview(
      `collection=finance-questions&id=${fresh.question}&locale=en`,
      'ifn',
    )
    expect([answer.status, answer.on]).toEqual([404, false])
    expect(answer.body).toContain('engleză')
    view('ifn')
    expect((await questionForView(`zz-q-${stamp}`, 'en')).doc).toBeNull()
  })

  /** Who must get what visitors get, though draft mode is on in their browser. */
  const outsiders = [undefined, 'norole', 'silozuri', 'motorina']

  it('gives the draft to its editor and the published text to everyone else', async () => {
    view('ifn')
    const mine = await productForView(product.slug, 'ro')
    expect(mine.doc?.title).toBe(`${SECRET} product`)
    expect(mine.preview).toEqual({ id: product.id, draft: true })
    for (const key of outsiders) {
      view(key)
      const theirs = await productForView(product.slug, 'ro')
      expect([theirs.doc?.title, theirs.preview]).toEqual([product.title, undefined])
      expect((await questionForView(`zz-q-${stamp}`, 'ro')).doc).toBeNull()
      expect((await guideForView(`zz-g-${stamp}`, 'ro')).doc).toBeNull()
      expect((await productForView(`zz-p-${stamp}`, 'ro')).doc).toBeNull()
    }
    view('ifn')
    expect((await questionForView(`zz-q-${stamp}`, 'ro')).doc?.title).toBe(`${SECRET} question`)
    expect((await guideForView(`zz-g-${stamp}`, 'ro')).doc?.title).toBe(`${SECRET} guide`)
    view('admin')
    expect((await productForView(product.slug, 'ro')).doc?.title).toBe(`${SECRET} product`)
    view('ifn', false)
    expect((await productForView(product.slug, 'ro')).doc?.title).toBe(product.title)
  })

  it('does the same for CMS pages, in each department', async () => {
    view('silozuri')
    expect((await getPageForView('/depozitare', 'ro'))?.page.title).toBe(`${SECRET} page`)
    for (const key of [undefined, 'norole', 'ifn']) {
      view(key)
      const found = await getPageForView('/depozitare', 'ro')
      expect([found?.page.title, found?.preview]).toEqual([page.title, undefined])
    }
    expect((await getPage('/depozitare', 'ro'))?.page.title).toBe(page.title)
  })

  it('keeps other drafts and private contacts out of a previewed page', async () => {
    const person = await payload.create({
      collection: 'people',
      data: { name: `Zz author ${stamp}`, phone: '0700000000', publishPhone: false } as never,
    })
    made.push({ collection: 'people' as never, id: person.id })
    const hidden = await newDraft('guides', {
      title: `${SECRET} other guide`,
      key: `zz-o-${stamp}`,
      slug: `zz-o-${stamp}`,
      section: 'finantare',
    })
    await saveAs('ifn', 'guides', fresh.guide, {
      relatedGuides: [hidden],
      relatedProducts: [product.id],
      author: person.id,
    })
    view('ifn')
    const { doc } = await guideForView(`zz-g-${stamp}`, 'ro')
    expect(doc?.relatedGuides).toEqual([hidden])
    // A linked credit with a newer draft shows its published title.
    expect((doc?.relatedProducts?.[0] as { title: string }).title).toBe(product.title)
    expect((doc?.author as { name: string }).name).toBe(`Zz author ${stamp}`)
    expect(JSON.stringify(doc)).not.toContain('0700000000')
  })

  it('builds a new child credit under its parent, with the bar and noindex', async () => {
    const template = await import('@/components/templates/FinanceProductPage')
    view('ifn')
    const args = ['ro', `zz-p-${stamp}`, product.slug] as const
    const tree = await template.FinanceProductPage({
      locale: args[0],
      slug: args[1],
      parentSlug: args[2],
    })
    const bar = elements(tree).find((e) => e.type === PreviewBar)
    expect(bar?.props).toMatchObject({ draft: true, id: fresh.product })
    expect((await template.financeProductMetadata(...args)).robots).toEqual({
      index: false,
      follow: false,
    })
    view(undefined)
    await expect(
      template.FinanceProductPage({ locale: 'ro', slug: args[1], parentSlug: args[2] }),
    ).rejects.toThrow()
    expect(await template.financeProductMetadata(...args)).toEqual({})
  })

  it('shows a draft whose address changed at the new address only', async () => {
    await saveAs('admin', 'finance-questions', fresh.question, { slug: `zz-q2-${stamp}` })
    expect((await preview(`collection=finance-questions&id=${fresh.question}`, 'ifn')).to).toBe(
      `/finantare/intrebari/zz-q2-${stamp}`,
    )
    view('ifn')
    expect((await questionForView(`zz-q2-${stamp}`, 'ro')).doc?.id).toBe(fresh.question)
    expect((await questionForView(`zz-q-${stamp}`, 'ro')).doc).toBeNull()
  })

  it('leaves nothing of a preview in the cached loaders, the sitemaps or llms.txt', async () => {
    next.cache.clear()
    view('ifn')
    await productForView(product.slug, 'ro')
    await questionForView(`zz-q2-${stamp}`, 'ro')
    view('silozuri')
    await getPageForView('/depozitare', 'ro')

    view(undefined, false)
    expect((await getFinanceProduct(product.slug, 'ro'))?.title).toBe(product.title)
    expect((await getPage('/depozitare', 'ro'))?.page.title).toBe(page.title)
    await listPages()
    await listQuestions('ro')
    const llms = await (await (await import('@/app/llms.txt/route')).GET()).text()
    const { segments } = await import('@/lib/seo/sitemap')
    const urls = JSON.stringify(await Promise.all(Object.values(segments).map((s) => s())))
    expect(llms + urls).not.toContain(SECRET)
    expect(llms + urls).not.toMatch(new RegExp(`zz-(q2|q|g|p)-${stamp}`))
    expect(JSON.stringify([...next.cache.values()])).not.toContain(SECRET)
  })

  it('stops after sign-out or a change of department, with the old cookie', async () => {
    const leaver = await account('leaver', ['ifn'])
    view('leaver')
    expect((await productForView(product.slug, 'ro')).preview?.draft).toBe(true)
    await payload.update({ collection: 'users', id: leaver.id, data: { roles: ['motorina'] } })
    expect((await productForView(product.slug, 'ro')).doc?.title).toBe(product.title)
    await payload.update({ collection: 'users', id: leaver.id, data: { roles: ['ifn'] } })
    expect((await productForView(product.slug, 'ro')).preview?.draft).toBe(true)
    await logoutOperation({
      allSessions: true,
      collection: payload.collections.users,
      req: await createLocalReq({ user: leaver.user }, payload),
    })
    const after = await productForView(product.slug, 'ro')
    expect([after.doc?.title, after.preview]).toEqual([product.title, undefined])
  })

  it('shows the English draft, and publishes as before', async () => {
    const english = await published('finance-products' as never, product.id, 'en')
    await saveAs('ifn', 'finance-products', product.id, { title: `${SECRET} english` }, 'en')
    view('ifn')
    const slug = english.slug as string
    expect((await productForView(slug, 'en')).doc?.title).toBe(`${SECRET} english`)
    view(undefined)
    expect((await productForView(slug, 'en')).doc?.title).toBe(english.title)

    expect((await published('finance-products' as never, product.id)).title).toBe(product.title)
    await payload.update({
      collection: 'finance-products',
      id: product.id,
      data: { _status: 'published' },
      locale: 'ro',
      context,
    })
    expect((await published('finance-products' as never, product.id)).title).toBe(
      `${SECRET} product`,
    )
    next.cache.clear()
    view('ifn')
    expect((await productForView(product.slug, 'ro')).preview).toEqual({
      id: product.id,
      draft: false,
    })
    await payload.update({
      collection: 'finance-products',
      id: product.id,
      data: { title: english.title as string, _status: 'published' },
      locale: 'en',
      context,
    })
  })
})
