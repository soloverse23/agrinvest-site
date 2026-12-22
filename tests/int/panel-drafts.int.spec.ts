// @vitest-environment node
import config from '@payload-config'
import { createLocalReq, getPayload, type Payload } from 'payload'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { DraftsBlock } from '@/components/admin/panel/DraftsBlock'
import { editScope } from '@/lib/panel/access'
import { countDrafts, draftRows, findDrafts, savedAt } from '@/lib/panel/drafts'

/** "Ciorne" (Phase 9): who sees which draft, the two groups, the count and who saved. */
vi.mock('next/cache', () => ({
  revalidateTag: () => {},
  unstable_cache: (fn: (...args: unknown[]) => Promise<unknown>) => fn,
}))

const stamp = Date.now()
const password = 'zz-local-test-only-1'
const context = { skipChildren: true }
const title = (what: string) => `ZZ-DRAFT ${what}`

let payload: Payload
const accounts: Record<string, { id: number; user: never }> = {}
const made: { collection: never; id: number }[] = []
let product: { id: number; title: string }
let page: { id: number; title: string }
let fresh: { question: number; guide: number; product: number }

async function account(key: string, roles: string[]) {
  const email = `zz-drafts-${key}-${stamp}@example.invalid`
  const user = await payload.create({
    collection: 'users',
    data: { email, password, roles, name: `Zz ${key} ${stamp}` } as never,
  })
  accounts[key] = { id: user.id, user: { ...user, collection: 'users' } as never }
}

const who = (key: string) => ({ payload, user: accounts[key].user })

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

/** Saves a draft as that account would from the panel (logged), or as a script would (null). */
const saveAs = (key: string | null, collection: string, id: number, data: object) =>
  payload.update({
    collection: collection as never,
    id,
    data: data as never,
    draft: true,
    locale: 'ro',
    context,
    ...(key ? { user: accounts[key].user, overrideAccess: false } : {}),
  })

const listed = async (key: string) => {
  const drafts = await findDrafts(who(key), 1000)
  const ids = (group: 'changed' | 'unpublished') =>
    (drafts?.[group].docs ?? []).map((d) => `${d.slug}:${d.id}`)
  return { drafts, changed: ids('changed'), unpublished: ids('unpublished') }
}

const rowOf = async (key: string, id: number, slug = 'finance-products') => {
  const drafts = (await findDrafts(who(key), 1000))!
  const doc = [...drafts.changed.docs, ...drafts.unpublished.docs].find(
    (d) => d.id === id && d.slug === slug,
  )!
  return (await draftRows(who(key), [doc], true, 'ro'))[0]
}

const block = async (key: string) => {
  const req = await createLocalReq({ user: accounts[key].user }, payload)
  const tree = await DraftsBlock({ req, lang: 'ro' })
  return tree ? renderToStaticMarkup(tree as React.ReactElement) : ''
}

describe('drafts in the panel', () => {
  beforeAll(async () => {
    payload = await getPayload({ config })
    await account('admin', ['admin'])
    await account('ifn', ['ifn'])
    await account('ifn2', ['ifn'])
    await account('silozuri', ['silozuri'])
    await account('motorina', ['motorina'])
    await account('norole', [])

    const first = async (collection: 'finance-products' | 'pages', where: object) =>
      (await payload.find({ collection, where: where as never, locale: 'ro', depth: 0, limit: 1 }))
        .docs[0]
    const credit = await first('finance-products', { _status: { equals: 'published' } })
    const stored = await first('pages', { path: { equals: '/depozitare' } })
    product = { id: credit.id, title: credit.title }
    page = { id: stored.id, title: stored.title }

    await saveAs('ifn', 'finance-products', product.id, { title: title('product') })
    await saveAs('silozuri', 'pages', page.id, { title: title('page') })
    fresh = {
      question: await newDraft('finance-questions', {
        title: title('question'),
        key: `zz-q-${stamp}`,
        slug: `zz-q-${stamp}`,
        topic: 'cost',
        product: product.id,
        answer: title('answer'),
      }),
      guide: await newDraft('guides', {
        title: title('guide'),
        key: `zz-g-${stamp}`,
        slug: `zz-g-${stamp}`,
        section: 'finantare',
      }),
      product: await newDraft('finance-products', {
        title: title('new child'),
        key: `zz-p-${stamp}`,
        slug: `zz-p-${stamp}`,
        parent: product.id,
      }),
    }
  })

  afterAll(async () => {
    for (const { collection, id } of made) await payload.delete({ collection, id, context })
    for (const [collection, doc] of [
      ['finance-products', product],
      ['pages', page],
    ] as const)
      await payload.update({
        collection,
        id: doc.id,
        data: { title: doc.title, _status: 'published' },
        locale: 'ro',
        context,
      })
    for (const { id } of Object.values(accounts)) await payload.delete({ collection: 'users', id })
  })

  it('lists to each department only what it may edit, in the two groups', async () => {
    const ifn = await listed('ifn')
    expect(ifn.changed).toContain(`finance-products:${product.id}`)
    expect(ifn.unpublished).toEqual(
      expect.arrayContaining([
        `finance-questions:${fresh.question}`,
        `guides:${fresh.guide}`,
        `finance-products:${fresh.product}`,
      ]),
    )
    expect(ifn.changed).not.toContain(`finance-questions:${fresh.question}`)
    expect(ifn.changed).not.toContain(`pages:${page.id}`)

    // Silozuri may read finance drafts in the panel, but not edit them.
    const silozuri = await listed('silozuri')
    expect(silozuri.changed).toContain(`pages:${page.id}`)
    expect([...silozuri.changed, ...silozuri.unpublished].join()).not.toMatch(/finance|guides/)

    const admin = await listed('admin')
    expect(admin.changed).toEqual(
      expect.arrayContaining([`pages:${page.id}`, `finance-products:${product.id}`]),
    )
  })

  it('shows nothing to an account without a department, without drafts, or a customer', async () => {
    const customer = {
      payload,
      user: { id: 1, collection: 'customers', roles: ['admin'] } as never,
    }
    for (const nobody of [who('norole'), who('motorina'), customer, { payload, user: null }]) {
      expect(await findDrafts(nobody, 10)).toBeNull()
      expect(await countDrafts(nobody)).toBeNull()
    }
    const req = await createLocalReq({}, payload)
    req.user = customer.user
    expect(await editScope(req, 'finance-products')).toBe(false)
  })

  it('names who saved only to the admin; a department learns yes, no or unknown', async () => {
    expect((await rowOf('ifn', product.id)).by).toBe('dumneavoastră')
    const other = await rowOf('ifn2', product.id)
    expect(other.by).toBe('alt cont')
    expect(JSON.stringify(other)).not.toMatch(/Zz ifn|zz-drafts/)
    expect((await rowOf('admin', product.id)).by).toBe(`Zz ifn ${stamp}`)
    // Saved by a script (no account): nothing is logged, so nobody is named.
    expect((await rowOf('ifn', fresh.guide, 'guides')).by).toBe('necunoscut')
    await expect(
      payload.find({ collection: 'audit-log', overrideAccess: false, user: accounts.ifn.user }),
    ).rejects.toThrow()

    const html = await block('ifn2')
    expect(html).toContain('alt cont')
    expect(html).not.toMatch(new RegExp(`Zz (ifn|admin) ${stamp}|zz-drafts`))
  })

  it('does not give a script save to the person who saved a moment before', async () => {
    await saveAs('ifn', 'guides', fresh.guide, { title: title('guide, by a person') })
    expect((await rowOf('ifn', fresh.guide, 'guides')).by).toBe('dumneavoastră')
    await saveAs(null, 'guides', fresh.guide, { title: title('guide, by a script') })
    for (const key of ['ifn', 'ifn2', 'admin'])
      expect((await rowOf(key, fresh.guide, 'guides')).by).toBe('necunoscut')
  })

  it('puts the changes first and keeps the never published ones collapsed', async () => {
    const html = await block('ifn')
    expect(html).toContain('Modificări nepublicate la pagini de pe site')
    expect(html.indexOf(title('product'))).toBeLessThan(html.indexOf('<details'))
    expect(html.indexOf(title('new child'))).toBeGreaterThan(html.indexOf('<details'))
    expect(html).not.toContain('<details class="panel-drafts__more" open')
    expect(html).toContain(`/admin/collections/finance-products/${product.id}`)
    expect(await block('motorina')).toBe('')
  })

  it('counts every draft, past the rows kept and past one batch of the query', async () => {
    const before = (await listed('ifn')).drafts!
    const extra = 205
    for (let i = 0; i < extra; i++)
      await newDraft('guides', {
        title: title(`bulk ${i}`),
        key: `zz-bulk-${i}-${stamp}`,
        slug: `zz-bulk-${i}-${stamp}`,
        section: 'finantare',
      })
    const few = (await findDrafts(who('ifn'), 2))!
    expect(few.unpublished.docs).toHaveLength(2)
    expect(few.unpublished.total).toBe(before.unpublished.total + extra)
    expect(await countDrafts(who('ifn'))).toBe(few.changed.total + few.unpublished.total)
    const all = (await listed('ifn')).unpublished
    expect(new Set(all).size).toBe(few.unpublished.total)
    // The newer guides do not push the changed credit out of its group.
    expect(few.changed.docs.map((d) => `${d.slug}:${d.id}`)).toContain(
      `finance-products:${product.id}`,
    )
  })

  it('shows the time in Romania, and drops a draft once it is published', async () => {
    expect(savedAt('2026-01-15T22:30:00.000Z', 'ro')).toContain('00:30')
    expect(savedAt('2026-07-15T22:30:00.000Z', 'ro')).toContain('01:30')
    await payload.update({
      collection: 'finance-products',
      id: product.id,
      data: { _status: 'published' },
      locale: 'ro',
      context,
    })
    const { changed, unpublished } = await listed('ifn')
    expect([...changed, ...unpublished]).not.toContain(`finance-products:${product.id}`)
  })
})
