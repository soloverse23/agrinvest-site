import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { around, diff, plainText } from '@/lib/audit/diff'
import { foldBatches, type PastEvent } from '@/lib/audit/history'
import { actionOf, auditLogin } from '@/lib/audit/record'
import { deviceOf } from '@/lib/audit/device'
import config from '@/payload.config'

const rich = (...paragraphs: string[]) => ({
  root: {
    type: 'root',
    children: paragraphs.map((t) => ({ type: 'paragraph', children: [{ type: 'text', text: t }] })),
  },
})

describe('activity log: what changed', () => {
  it('lists changed text fields with before and after, and skips bookkeeping', () => {
    const changes = diff(
      { id: 1, title: 'Grâu', updatedAt: 'a', meta: { title: 'Vechi' }, hash: 'x' },
      { id: 1, title: 'Grâu panificabil', updatedAt: 'b', meta: { title: 'Vechi' }, hash: 'y' },
    )
    expect(changes).toEqual([{ field: 'title', before: 'Grâu', after: 'Grâu panificabil' }])
  })

  it('looks inside blocks and rich text, ignoring block ids', () => {
    const before = { content: [{ id: 'a1', blockType: 'text', body: rich('Prețul de azi.') }] }
    const after = { content: [{ id: 'b2', blockType: 'text', body: rich('Prețul de mâine.') }] }
    expect(diff(before, after)).toEqual([
      { field: 'content.1.body', before: 'Prețul de azi.', after: 'Prețul de mâine.' },
    ])
    expect(plainText(rich('Unu', 'Doi'))).toBe('Unu Doi')
  })

  it('says a list of values changed, and ignores missing → empty', () => {
    expect(diff({ tags: [1, 2] }, { tags: [1, 3] })).toEqual([{ field: 'tags', list: true }])
    expect(diff({}, { note: '', tags: [] })).toEqual([])
  })

  it('shows the part of a long text that changed', () => {
    const a = `${'x'.repeat(500)} vechi`
    const b = `${'x'.repeat(500)} nou`
    const [from, to] = around(a, b)
    expect(from).toMatch(/^….*vechi$/)
    expect(to).toMatch(/^….*nou$/)
  })

  it('names publish and unpublish from the status', () => {
    expect(actionOf('create', undefined, {}, false)).toBe('create')
    expect(actionOf('update', { _status: 'draft' }, { _status: 'published' }, false)).toBe(
      'publish',
    )
    expect(actionOf('update', { _status: 'published' }, { _status: 'draft' }, false)).toBe(
      'unpublish',
    )
    // Saving a draft of a published page is a change, not an unpublish.
    expect(actionOf('update', { _status: 'published' }, { _status: 'draft' }, true)).toBe('update')
  })

  it('reads a device from the browser string', () => {
    expect(
      deviceOf(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      ),
    ).toBe('Chrome · macOS')
  })
})

describe('activity log: history before the log', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 10, 20, 10, 0, s)).toISOString()
  const ev = (section: string, docId: string, s: number): PastEvent => ({
    key: `${section}${docId}${s}`,
    at: at(s),
    kind: 'update',
    section,
    docId,
  })

  it('folds documents saved within seconds into one import row', () => {
    const imported = Array.from({ length: 6 }, (_, i) => ev('products', String(i), i * 2))
    const edit = ev('products', '99', 50)
    const folded = foldBatches([...imported, edit, { ...ev('users', '1', 3), kind: 'login' }])
    expect(folded.map((e) => e.kind)).toEqual(['update', 'batch', 'login'])
    expect(folded[1]).toMatchObject({ count: 6, from: at(0), at: at(10) })
  })
})

describe('activity log: hooks', () => {
  let payload: Payload
  const pages: number[] = []
  let userId: number

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    const user = await payload.create({
      collection: 'users',
      data: {
        email: 'zz-audit@example.com',
        password: 'zz-audit-pass-1',
        name: 'ZZ Audit',
        roles: ['continut'],
      } as never,
    })
    userId = user.id
  })
  afterAll(async () => {
    for (const id of pages) await payload.delete({ collection: 'pages', id }).catch(() => undefined)
    await payload
      .delete({
        collection: 'audit-log' as never,
        where: { user: { equals: userId } } as never,
        overrideAccess: true,
      })
      .catch(() => undefined)
    await payload
      .delete({
        collection: 'audit-log' as never,
        where: { userName: { equals: 'zz-audit@example.com' } } as never,
        overrideAccess: true,
      })
      .catch(() => undefined)
    await payload.delete({ collection: 'users', id: userId }).catch(() => undefined)
  })

  const rows = async (action: string) =>
    (
      await payload.find({
        collection: 'audit-log',
        where: { and: [{ user: { equals: userId } }, { action: { equals: action } }] },
        sort: '-createdAt',
        depth: 0,
      })
    ).docs

  it('records a sign-in', async () => {
    // payload.login cannot sign a token under jsdom; the hook is what it would call.
    const user = await payload.findByID({ collection: 'users', id: userId })
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })
    await auditLogin({ req: { payload, headers, context: {} }, user } as never)
    const [row] = await rows('login')
    expect(row).toMatchObject({ userName: 'ZZ Audit', roles: 'continut', ip: '203.0.113.7' })
  })

  it('records who changed what, and nothing for work without a staff account', async () => {
    const page = await payload.create({
      collection: 'pages',
      data: { title: 'ZZ jurnal', slug: 'zz-jurnal', department: 'continut' } as never,
    })
    pages.push(page.id)
    // A script (no user) is not logged.
    expect(await rows('create')).toHaveLength(0)

    const user = {
      ...(await payload.findByID({ collection: 'users', id: userId })),
      collection: 'users',
    }
    await payload.update({
      collection: 'pages',
      id: page.id,
      data: { title: 'ZZ jurnal nou' } as never,
      user,
      overrideAccess: true,
    })
    const [row] = await rows('update')
    expect(row).toMatchObject({
      section: 'pages',
      docId: String(page.id),
      docTitle: 'ZZ jurnal nou',
    })
    expect(row.changes).toContainEqual({
      field: 'title',
      before: 'ZZ jurnal',
      after: 'ZZ jurnal nou',
    })

    // Saving again with nothing changed writes no row.
    await payload.update({
      collection: 'pages',
      id: page.id,
      data: { title: 'ZZ jurnal nou' } as never,
      user,
      overrideAccess: true,
    })
    expect(await rows('update')).toHaveLength(1)
  })

  it('lets only the admin read the log, and nobody write it', async () => {
    const as = (roles: string[]) => ({ id: 990002, collection: 'users', roles }) as never
    await expect(
      payload.find({ collection: 'audit-log', overrideAccess: false, user: as(['continut']) }),
    ).rejects.toThrow()
    await expect(
      payload.find({
        collection: 'audit-log',
        overrideAccess: false,
        user: as(['admin']),
        limit: 1,
      }),
    ).resolves.toBeTruthy()
    await expect(
      payload.create({
        collection: 'audit-log',
        data: { action: 'login' },
        overrideAccess: false,
        user: as(['admin']),
      }),
    ).rejects.toThrow()
  })
})
