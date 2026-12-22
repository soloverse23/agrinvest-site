import { readFileSync } from 'node:fs'

import { fieldSchemasToFormState } from '@payloadcms/ui/forms/fieldSchemasToFormState'
import { getPayload, type Field, type Payload, type SanitizedCollectionConfig } from 'payload'
import { reduceFieldsToValues } from 'payload/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  departments,
  editors,
  hiddenUnlessAdmin,
  hiddenUnlessOwner,
  ownersOf,
  sectionsFor,
} from '@/access/departments'
import { defaultDepartment } from '@/collections/Pages'
import { departmentAccount } from '@/fields/staff'
import { parseLink } from '@/lib/panel/find'
import { editLinksFor } from '@/lib/panel/here'
import { targetsFor } from '@/lib/panel/onPage'
import { rt } from '@/lib/richtext'
import config from '@/payload.config'

const as = (roles: string[], id = 990001) =>
  ({ id, collection: 'users', email: 'zz-panel@example.com', roles }) as never

/** What the edit screen would submit for `doc`, saved unchanged by an account with `roles`. */
async function formSubmit(
  payload: unknown,
  collection: SanitizedCollectionConfig,
  doc: Record<string, unknown>,
  roles: string[],
  locale: 'ro' | 'en' = 'ro',
) {
  const state = await fieldSchemasToFormState({
    id: doc.id as number,
    collectionSlug: collection.slug,
    data: structuredClone(doc),
    documentData: structuredClone(doc),
    fields: collection.fields,
    fieldSchemaMap: new Map(),
    operation: 'update',
    permissions: true,
    preferences: { fields: {} },
    renderAllFields: false,
    req: { payload, user: as(roles), locale, i18n: { t: (k: string) => k }, context: {} },
    schemaPath: collection.slug,
    skipValidation: true,
  } as never)
  const hidden = Object.entries(state)
    .filter(([path, field]) => field.passesCondition === false && !path.includes('_index'))
    .map(([path]) => path)
  return { hidden, data: JSON.parse(JSON.stringify(reduceFieldsToValues(state, true))) }
}

/** The names of the fields a form hides for these roles, from the collection's conditions. */
function hiddenNames(fields: Field[], data: object, user: unknown, inside = false): string[] {
  return fields.flatMap((field) => {
    const condition = (field as { admin?: { condition?: unknown } }).admin?.condition
    const hidden =
      inside || (typeof condition === 'function' && !condition(data, data, { user } as never))
    if (field.type === 'tabs') {
      const tabs = field.tabs.map((tab) => ({ ...tab, type: 'collapsible' }) as never as Field)
      return hiddenNames(tabs, data, user, hidden)
    }
    const name = (field as { name?: string }).name
    if (name) {
      if (hidden) return [name]
      return field.type === 'group' ? hiddenNames(field.fields, data, user) : []
    }
    return 'fields' in field ? hiddenNames(field.fields, data, user, hidden) : []
  })
}

describe('department forms', () => {
  const collection = async (slug: string) =>
    (await config).collections.find((c) => c.slug === slug)!

  it('treats only a staff account without the admin role as a department', () => {
    expect(departmentAccount(as(['ifn']))).toBe(true)
    expect(departmentAccount(as(['ifn', 'admin']))).toBe(false)
    expect(departmentAccount({ collection: 'customers', roles: [] })).toBe(false)
    // Deploy scripts, the seed and tests have no account: every field behaves as visible.
    expect(departmentAccount(undefined)).toBe(false)
    expect(departmentAccount(null)).toBe(false)
  })

  it('hides the technical finance fields from departments, never from the admin', async () => {
    const expected: Record<string, [object, string[]]> = {
      'finance-questions': [
        { topic: 'cost', product: 1 },
        ['key', 'topic', 'order', 'popular', 'product', 'guide', 'related', 'seo', 'status'],
      ],
      'finance-products': [
        {},
        ['key', 'parent', 'order', 'harvestCalendar', 'showTools', 'borrowers'].concat([
          'guarantees',
          'documents',
          'advisor',
          'relatedProducts',
          'relatedGuides',
          'seo',
        ]),
      ],
      guides: [
        { section: 'finantare' },
        ['key', 'section', 'relatedProducts', 'relatedGuides', 'seo']
          // Already limited to farmer guides, or to articles.
          .concat(['status', 'pillar', 'tools', 'shopProducts', 'brief']),
      ],
    }
    for (const [slug, [data, names]] of Object.entries(expected)) {
      const { fields } = await collection(slug)
      expect(hiddenNames(fields, data, as(['ifn'])).sort(), slug).toEqual([...names].sort())
      for (const user of [as(['admin']), undefined]) {
        const hidden = hiddenNames(fields, data, user)
        // What stays hidden then is the guides' own per-section conditions.
        expect(
          hidden.filter((n) => !['pillar', 'tools', 'shopProducts', 'brief'].includes(n)),
          slug,
        ).toEqual([])
      }
    }
  })

  it('shows a missing topic or credit, so publishing is still checked for them', async () => {
    const { fields } = await collection('finance-questions')
    const hidden = hiddenNames(fields, {}, as(['ifn']))
    expect(hidden).not.toContain('topic')
    expect(hidden).not.toContain('product')
  })

  it('shows the borrower and guarantee lists only while they hold something', async () => {
    const { fields } = await collection('finance-products')
    const filled = hiddenNames(
      fields,
      { borrowers: ['pfa'], guarantees: [{ kind: 'machinery' }], documents: [{ label: 'x' }] },
      as(['ifn']),
    )
    expect(filled).not.toContain('borrowers')
    expect(filled).not.toContain('guarantees')
    expect(filled).toContain('documents')
    expect(filled).not.toContain('process')
    // Form data gives an empty list as no rows: a count of 0 or an empty array.
    for (const empty of [{ borrowers: [], guarantees: 0 }, {}])
      expect(hiddenNames(fields, empty, as(['ifn']))).toEqual(
        expect.arrayContaining(['borrowers', 'guarantees', 'documents']),
      )
  })

  it('leaves Conținut its article SEO, and the finance hub only its texts', async () => {
    const guides = await collection('guides')
    const article = hiddenNames(guides.fields, { section: 'ghid' }, as(['continut']))
    expect(article).not.toContain('seo')
    expect(article).not.toContain('relatedProducts')
    const pages = await collection('pages')
    const hub = hiddenNames(pages.fields, { path: '/finantare' }, as(['ifn']))
    expect(hub).toEqual(expect.arrayContaining(['layout', 'faq', 'seo']))
    expect(hub).not.toContain('title')
    expect(hub).not.toContain('summary')
    const other = hiddenNames(pages.fields, { path: '/cereale' }, as(['cereale']))
    expect(other).not.toContain('layout')
    expect(other).not.toContain('faq')
  })

  // `admin.condition` on a value field would drop NOT NULL and change the generated types.
  it('labels the address field, explains it, and never gives it a condition', async () => {
    type Node = Field & { fields?: Field[]; tabs?: { fields: Field[] }[] }
    /** The chain of fields from the top of the form down to the one named `slug`. */
    const chain = (fields: Field[]): Node[] | undefined => {
      for (const field of fields as Node[]) {
        if ((field as { name?: string }).name === 'slug') return [field]
        const inner = field.tabs
          ? (field.tabs.map((tab) => ({ ...tab, type: 'collapsible' })) as never as Field[])
          : field.fields
        const found = inner && chain(inner)
        if (found) return [field, ...found]
      }
    }
    const collections = (await config).collections
    const withSlug = collections.flatMap((c) => {
      const found = chain(c.fields)
      return found ? [{ slug: c.slug, found }] : []
    })
    expect(withSlug.map((c) => c.slug)).toEqual(
      expect.arrayContaining(['pages', 'guides', 'finance-questions', 'crops', 'bases']),
    )
    for (const { slug, found } of withSlug) {
      for (const field of found) {
        const admin = (field as { admin?: { condition?: unknown; hidden?: unknown } }).admin
        expect(admin?.condition, slug).toBeUndefined()
        expect(admin?.hidden, slug).toBeFalsy()
      }
      expect((found.at(-1) as { label?: unknown }).label, slug).toEqual({
        ro: 'Ultima parte a adresei (link)',
        en: 'Last part of the address (link)',
      })
      const group = found.find((field) => field.type === 'group') as {
        label?: unknown
        admin?: { description?: unknown }
      }
      // Payload shows a group's description only when the group has a label.
      expect(group.label, slug).toBeTruthy()
      expect(group.admin?.description, slug).toEqual({
        ro: 'Doar administratorul o poate modifica, ca linkurile să nu se schimbe.',
        en: 'Only the administrator can change it, so links stay the same.',
      })
    }
  })

  // Display only. The names are Payload's own, so an upgrade that renames one fails here.
  it('hides the revert and unlock buttons from departments by style', () => {
    const read = (file: string) => readFileSync(file, 'utf8')
    const styles = read('src/app/(payload)/custom.scss')
    const simple = styles.slice(styles.indexOf("html[data-panel='simple'] {"))
    const block = simple.slice(0, simple.indexOf('\n}\n'))
    expect(block).toContain('#action-revert-to-published,')
    expect(block).toContain('.slug-field-component__actions {')
    const ui = 'node_modules/@payloadcms/ui/dist'
    expect(read(`${ui}/elements/Status/index.js`)).toContain('action-revert-to-published')
    expect(read(`${ui}/fields/Slug/index.js`)).toContain('slug-field-component__actions')
  })

  it('keeps hidden required fields required in the schema', async () => {
    const flat = async (slug: string, name: string) =>
      (await collection(slug)).flattenedFields.find((f) => f.name === name) as {
        required?: boolean
        admin?: { condition?: unknown }
      }
    for (const [slug, name] of [
      ['finance-questions', 'key'],
      ['finance-questions', 'slug'],
      ['finance-questions', 'topic'],
      ['finance-questions', 'product'],
      ['finance-products', 'slug'],
      ['crops', 'key'],
      ['pages', 'languages'],
    ]) {
      const field = await flat(slug, name)
      expect(field.required, `${slug}.${name}`).toBe(true)
      expect(field.admin?.condition, `${slug}.${name}`).toBeUndefined()
    }
  })

  it('submits hidden values unchanged with a department save', async () => {
    const doc = {
      id: 1,
      title: 'Întrebare',
      key: 'zz-q',
      slug: 'zz-q',
      topic: 'cost',
      order: 7,
      popular: true,
      answer: 'Răspuns',
      product: 2,
      guide: 3,
      related: [4, 5],
      seo: { title: 'T', description: 'D', image: null, noindex: true },
      review: { legalStatus: 'ifn-reviewed', status: 'confirmed' },
    }
    const payload = { config: await config, logger: console }
    const { hidden, data } = await formSubmit(payload, await collection('finance-questions'), doc, [
      'ifn',
    ])
    expect(hidden).toEqual(expect.arrayContaining(['key', 'topic', 'product', 'seo']))
    for (const name of ['key', 'slug', 'topic', 'order', 'popular', 'product', 'guide'] as const)
      expect(data[name], name).toEqual(doc[name])
    expect(data.related).toEqual(doc.related)
    expect(data.seo).toEqual(doc.seo)
    expect(data.review.status).toBe('confirmed')
  })
})

describe('staff panel departments', () => {
  let payload: Payload
  const created: {
    collection:
      | 'pages'
      | 'users'
      | 'leads'
      | 'guides'
      | 'finance-products'
      | 'finance-questions'
      | 'crops'
      | 'bases'
    id: number
  }[] = []

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
  })
  afterAll(async () => {
    for (const { collection, id } of created.reverse())
      await payload.delete({ collection, id }).catch(() => undefined)
  })

  it('gives every section to at least one department', () => {
    for (const role of Object.keys(departments) as (keyof typeof departments)[])
      for (const slug of departments[role].sections)
        expect(
          payload.collections[slug as never] || payload.config.globals.find((g) => g.slug === slug),
        ).toBeTruthy()
    expect(ownersOf('orders')).toEqual(['comercial'])
    // No department quotes grain buy prices for now (2026-12-11): the admin's only.
    expect(ownersOf('buy-prices')).toEqual([])
    expect(ownersOf('bases')).toEqual(['silozuri'])
    expect(ownersOf('diesel-prices')).toEqual(['motorina'])
    expect(ownersOf('pages')).toEqual([
      'cereale',
      'silozuri',
      'comercial',
      'ifn',
      'logistica',
      'continut',
    ])
  })

  it('shows a department only its own sections', () => {
    const shop = { user: as(['comercial']) }
    expect(hiddenUnlessOwner('products')(shop)).toBe(false)
    expect(hiddenUnlessOwner('buy-prices')(shop)).toBe(true)
    expect(hiddenUnlessOwner('buy-prices')({ user: as(['cereale']) })).toBe(true)
    expect(hiddenUnlessOwner('buy-prices')({ user: as(['admin']) })).toBe(false)
    expect(hiddenUnlessAdmin(shop)).toBe(true)
    expect(hiddenUnlessOwner('pages')({ user: as(['admin']) })).toBe(false)
    expect(hiddenUnlessOwner('pages')({ user: as([]) })).toBe(true)
    expect(hiddenUnlessOwner('pages')({ user: as(['motorina']) })).toBe(true)
    expect(sectionsFor({ user: as(['motorina']) })).toEqual(['motorina'])
    expect(sectionsFor({ user: as(['admin']) })).toEqual(Object.keys(departments))
  })

  it('splits shared sections by document', () => {
    const req = (roles: string[]) => ({ req: { user: as(roles) } }) as never
    expect(editors('pages')(req(['admin']))).toBe(true)
    expect(editors('pages')(req(['cereale']))).toEqual({ department: { in: ['cereale'] } })
    expect(editors('guides')(req(['ifn']))).toEqual({
      section: { in: ['finantare', 'pagina-finantare'] },
    })
    expect(editors('leads')(req(['logistica']))).toEqual({ type: { in: ['logistica'] } })
    expect(editors('leads')(req(['cereale', 'motorina']))).toEqual({
      type: { in: ['vanzare-cereale', 'depozitare', 'motorina'] },
    })
    expect(editors('products')(req(['comercial']))).toBe(true)
    expect(editors('guides')(req(['comercial']))).toBe(false)
  })

  it('gives a new page the department of its path', () => {
    expect(defaultDepartment('/')).toBe('continut')
    expect(defaultDepartment('/cereale')).toBe('cereale')
    expect(defaultDepartment('/depozitare/uscare')).toBe('silozuri')
    expect(defaultDepartment('/retur')).toBe('comercial')
    expect(defaultDepartment('/livrare')).toBe('logistica')
    expect(defaultDepartment('/finantare')).toBe('ifn')
    expect(defaultDepartment('/cookie-uri')).toBeNull()
  })

  it('never trusts a role on an account of another collection', () => {
    const user = { collection: 'customers', roles: ['admin'] } as never
    expect(editors('pages')({ req: { user } } as never)).toBe(false)
  })

  it('lets a department edit its own page only, and never delete or create one', async () => {
    const page = await payload.create({
      collection: 'pages',
      data: { title: 'ZZ panel page', slug: 'zz-panel-page', department: 'logistica' } as never,
      draft: true,
    })
    created.push({ collection: 'pages', id: page.id })

    const updated = await payload.update({
      collection: 'pages',
      id: page.id,
      data: { title: 'ZZ panel page edited', department: 'cereale' } as never,
      draft: true,
      overrideAccess: false,
      user: as(['logistica']),
    })
    expect(updated.title).toBe('ZZ panel page edited')
    // Only the admin moves a page to another department.
    expect((updated as { department?: string }).department).toBe('logistica')

    await expect(
      payload.delete({
        collection: 'pages',
        id: page.id,
        overrideAccess: false,
        user: as(['logistica']),
      }),
    ).rejects.toThrow()
    await expect(
      payload.update({
        collection: 'pages',
        id: page.id,
        data: { title: 'no' },
        overrideAccess: false,
        user: as(['continut']),
      }),
    ).rejects.toThrow()
    await expect(
      payload.create({
        collection: 'pages',
        data: { title: 'ZZ new', slug: 'zz-new' } as never,
        overrideAccess: false,
        user: as(['continut']),
      }),
    ).rejects.toThrow()
  })

  it('keeps hidden values when a department saves and publishes its form', async () => {
    const product = await payload.create({
      collection: 'finance-products',
      data: { title: 'ZZ panel credit', slug: 'zz-panel-credit', key: 'zz-panel-credit' } as never,
      draft: true,
    })
    created.push({ collection: 'finance-products', id: product.id })
    const question = await payload.create({
      collection: 'finance-questions',
      data: {
        title: 'ZZ panel question',
        slug: 'zz-panel-question',
        key: 'zz-panel-question',
        topic: 'cost',
        order: 7,
        popular: true,
        product: product.id,
        answer: 'Răspuns',
        factors: [{ text: 'unu' }, { text: 'doi' }],
        seo: { title: 'ZZ seo', description: 'ZZ description' },
        _status: 'published',
      } as never,
    })
    created.push({ collection: 'finance-questions', id: question.id })
    await payload.update({
      collection: 'finance-questions',
      id: question.id,
      locale: 'en',
      data: {
        title: 'ZZ en',
        slug: 'zz-panel-en',
        answer: 'Answer',
        factors: [{ text: 'one' }, { text: 'two' }],
        seo: { title: 'ZZ seo en' },
      } as never,
    })

    const read = async (locale: 'ro' | 'all') =>
      (await payload.findByID({
        collection: 'finance-questions',
        id: question.id,
        locale,
        fallbackLocale: false,
        depth: 0,
        draft: true,
      })) as unknown as Record<string, unknown>
    const before = await read('all')
    // A draft first, then publishing: both go through the department's form.
    for (const _status of ['draft', 'published']) {
      const { data } = await formSubmit(
        payload,
        payload.collections['finance-questions'].config,
        await read('ro'),
        ['ifn'],
      )
      await payload.update({
        collection: 'finance-questions',
        id: question.id,
        locale: 'ro',
        data: { ...data, answer: `Răspuns ${_status}`, _status } as never,
        draft: _status === 'draft',
        overrideAccess: false,
        user: as(['ifn']),
      })
      const after = await read('all')
      for (const name of ['key', 'slug', 'topic', 'order', 'popular', 'product', 'seo'])
        expect(after[name], `${_status}: ${name}`).toEqual(before[name])
    }
  })

  /**
   * Saves `id` the way a department's edit screen does, a draft and then a publish in each
   * language, and expects every value other than the edited one to stay as it was.
   */
  async function saveAsStaff(
    slug: 'pages' | 'guides' | 'finance-products' | 'finance-questions',
    id: number,
    edit: string,
    label: string,
  ) {
    const read = async (locale: 'ro' | 'en' | 'all') =>
      (await payload.findByID({
        collection: slug,
        id,
        locale,
        fallbackLocale: false,
        depth: 0,
        draft: true,
      })) as unknown as Record<string, unknown>
    // An empty list reads as [], null or nothing, depending on how it was last saved.
    const rest = (doc: Record<string, unknown>) =>
      JSON.parse(
        JSON.stringify(doc, (key, value) =>
          [edit, 'updatedAt', '_status'].includes(key) ||
          value === null ||
          (Array.isArray(value) && value.length === 0)
            ? undefined
            : value,
        ),
      )
    const before = rest(await read('all'))
    for (const _status of ['draft', 'published'])
      for (const locale of ['ro', 'en'] as const) {
        const { data } = await formSubmit(
          payload,
          payload.collections[slug].config,
          await read(locale),
          ['ifn'],
          locale,
        )
        await payload.update({
          collection: slug,
          id,
          locale,
          data: { ...data, [edit]: `${label} ${_status} ${locale}`, _status } as never,
          draft: _status === 'draft',
          overrideAccess: false,
          user: as(['ifn']),
        })
        const after = await read('all')
        expect(rest(after), `${label}: ${_status} ${locale}`).toEqual(before)
        expect((after[edit] as Record<string, string>)[locale]).toBe(
          `${label} ${_status} ${locale}`,
        )
      }
  }

  const productText = (l: string) => ({
    title: `ZZ panel credit ${l}`,
    slug: `zz-panel-full-${l}`,
    answer: `Răspuns ${l}.`,
    fits: rt(`Pentru cine ${l}.`),
    notFor: rt('Nu pentru toți.'),
    finances: rt('Ce finanțează.'),
    repayment: rt('Rate.'),
    risks: rt('Riscuri.'),
    example: { title: 'Exemplu', scenario: rt('O fermă.'), rows: [{ label: 'Sumă', value: '1' }] },
    process: [{ title: 'Cerere', body: 'Trimiteți cererea.' }],
    seo: { title: `ZZ seo ${l}`, description: 'ZZ' },
  })

  it.each(['filled', 'empty'])(
    'keeps every value of a finance product with %s lists',
    async (lists) => {
      const filled = lists === 'filled'
      const list = (l: string) => ({
        guarantees: filled ? [{ kind: 'machinery', note: `Utilaj ${l}` }] : [],
        documents: filled ? [{ audience: 'all', label: `Act ${l}` }] : [],
      })
      const product = await payload.create({
        collection: 'finance-products',
        data: {
          ...productText('ro'),
          ...list('ro'),
          slug: `zz-panel-${lists}-ro`,
          key: `zz-panel-${lists}`,
          order: 7,
          harvestCalendar: false,
          borrowers: filled ? ['pfa'] : [],
          _status: 'published',
        } as never,
      })
      created.push({ collection: 'finance-products', id: product.id })
      await payload.update({
        collection: 'finance-products',
        id: product.id,
        locale: 'en',
        data: {
          ...productText('en'),
          ...list('en'),
          slug: `zz-panel-${lists}-en`,
          _status: 'published',
        } as never,
      })
      await saveAsStaff('finance-products', product.id, 'answer', lists)
    },
  )

  it('keeps every value of a finance question and a finance guide', async () => {
    const product = await payload.create({
      collection: 'finance-products',
      data: { title: 'ZZ panel target', slug: 'zz-panel-target', key: 'zz-panel-target' } as never,
      draft: true,
    })
    created.push({ collection: 'finance-products', id: product.id })
    const seo = { title: 'ZZ seo', description: 'ZZ description' }
    const question = await payload.create({
      collection: 'finance-questions',
      data: {
        title: 'ZZ all question',
        slug: 'zz-all-question',
        key: 'zz-all-question',
        topic: 'cost',
        order: 7,
        popular: true,
        product: product.id,
        answer: 'Răspuns',
        factors: [{ text: 'unu' }, { text: 'doi' }],
        seo,
        _status: 'published',
      } as never,
    })
    const guide = await payload.create({
      collection: 'guides',
      data: {
        title: 'ZZ all guide',
        slug: 'zz-all-guide',
        section: 'finantare',
        summary: 'Rezumat',
        body: rt('Text.'),
        relatedProducts: [],
        seo,
        _status: 'published',
      } as never,
    })
    created.push({ collection: 'finance-questions', id: question.id })
    created.push({ collection: 'guides', id: guide.id })
    await payload.update({
      collection: 'finance-questions',
      id: question.id,
      locale: 'en',
      data: {
        title: 'ZZ en',
        slug: 'zz-all-question-en',
        answer: 'Answer',
        factors: [{ text: 'one' }, { text: 'two' }],
        seo: { title: 'ZZ seo en' },
        _status: 'published',
      } as never,
    })
    await payload.update({
      collection: 'guides',
      id: guide.id,
      locale: 'en',
      data: {
        title: 'ZZ en',
        slug: 'zz-all-guide-en',
        summary: 'Summary',
        body: rt('Text.'),
        _status: 'published',
      } as never,
    })
    await saveAsStaff('finance-questions', question.id, 'answer', 'question')
    await saveAsStaff('guides', guide.id, 'summary', 'guide')
  })

  it('keeps every value of the finance hub', async () => {
    const found = await payload.find({
      collection: 'pages',
      where: { path: { equals: '/finantare' } },
      limit: 1,
      depth: 0,
    })
    await saveAsStaff('pages', found.docs[0].id, 'summary', 'hub')
  })

  // Field access drops the address from the data a department restores. Today the failed
  // validation of that field is what stops the restore, so it must not be hidden.
  it('never loses the Romanian address when a department restores a version', async () => {
    const product = await payload.create({
      collection: 'finance-products',
      data: {
        ...productText('ro'),
        slug: 'zz-panel-restore',
        key: 'zz-panel-restore',
        _status: 'published',
      } as never,
    })
    created.push({ collection: 'finance-products', id: product.id })
    // With a second language the restored data loses only the Romanian value.
    await payload.update({
      collection: 'finance-products',
      id: product.id,
      locale: 'en',
      data: { ...productText('en'), _status: 'published' } as never,
    })
    const { docs } = await payload.findVersions({
      collection: 'finance-products',
      where: { parent: { equals: product.id } },
      sort: '-updatedAt',
      limit: 1,
      depth: 0,
    })
    for (const draft of [false, true]) {
      await payload
        .restoreVersion({
          collection: 'finance-products',
          id: docs[0].id as string,
          draft,
          overrideAccess: false,
          user: as(['ifn']),
        })
        .catch(() => undefined)
      for (const latest of [false, true]) {
        const doc = await payload.findByID({
          collection: 'finance-products',
          id: product.id,
          locale: 'ro',
          fallbackLocale: false,
          draft: latest,
          depth: 0,
        })
        expect(doc.slug).toBe('zz-panel-restore')
      }
    }
  })

  // Versions, in each collection a department edits: it can open and read them, and restoring
  // an older one never costs a value only the admin sets or sees. Today the restore is refused
  // for the address; if it starts working, the same values must still be there.
  it.each(['pages', 'guides', 'finance-questions', 'crops', 'bases'] as const)(
    'loses nothing when a department restores an older version: %s',
    async (slug) => {
      const make = async (collection: string, data: object) => {
        const doc = await payload.create({
          collection: collection as 'pages',
          data: data as never,
        })
        created.push({ collection: collection as 'pages', id: doc.id })
        return doc.id
      }
      const key = `zz-old-${slug}`
      const cases = {
        pages: async () => ({
          role: 'logistica',
          title: 'title',
          data: {
            title: 'ZZ old page',
            slug: key,
            department: 'logistica',
            isHome: false,
            languages: ['ro', 'en'],
            parent: await make('pages', {
              title: 'ZZ old parent',
              slug: 'zz-old-parent',
              _status: 'published',
            }),
          },
        }),
        guides: async () => ({
          role: 'ifn',
          title: 'title',
          data: {
            title: 'ZZ old guide',
            slug: key,
            key,
            section: 'finantare',
            summary: 'Răspuns',
            body: rt('Textul.'),
          },
        }),
        'finance-questions': async () => ({
          role: 'ifn',
          title: 'title',
          data: {
            title: 'ZZ old question',
            slug: key,
            key,
            topic: 'cost',
            answer: 'Răspuns',
            product: await make('finance-products', {
              ...productText('ro'),
              slug: 'zz-old-credit',
              key: 'zz-old-credit',
              _status: 'published',
            }),
          },
        }),
        crops: async () => ({
          role: 'cereale',
          title: 'name',
          data: { name: 'ZZ old crop', slug: key, key },
        }),
        bases: async () => ({
          role: 'silozuri',
          title: 'name',
          data: { name: 'ZZ old base', slug: key },
        }),
      }
      const { role, title, data } = await cases[slug]()
      const id = await make(slug, { ...data, _status: 'published' })
      // A second language, then a later change, so there is an older version with both.
      for (const locale of ['en', 'ro'] as const)
        await payload.update({
          collection: slug,
          id,
          locale,
          data: {
            [title]: `ZZ old ${slug} ${locale}`,
            ...(locale === 'en' && slug !== 'bases' ? { slug: `${key}-en` } : {}),
            ...(locale === 'en' && slug === 'finance-questions' ? { answer: 'Answer' } : {}),
            ...(locale === 'en' && slug === 'guides'
              ? { summary: 'Answer', body: rt('Text.') }
              : {}),
            _status: 'published',
          } as never,
        })

      const kept = async (draft: boolean) => {
        const doc = (await payload.findByID({
          collection: slug,
          id,
          locale: 'all',
          fallbackLocale: false,
          depth: 0,
          draft,
        })) as unknown as Record<string, unknown>
        const names = ['slug', 'key', 'section', 'department', 'parent', 'languages', 'isHome']
        return Object.fromEntries(
          names.filter((name) => name in data).map((name) => [name, doc[name]]),
        )
      }
      const before = await kept(false)
      expect(Object.values(before)).not.toContain(undefined)

      const staff = { overrideAccess: false, user: as([role]) }
      const { docs } = await payload.findVersions({
        collection: slug,
        where: { parent: { equals: id } },
        sort: '-updatedAt',
        depth: 0,
        ...staff,
      })
      expect(docs.length).toBeGreaterThanOrEqual(3)
      const older = docs[1].id as string
      const opened = await payload.findVersionByID({ collection: slug, id: older, ...staff })
      expect(opened.parent).toBeTruthy()

      for (const draft of [true, false]) {
        const refusal = await payload
          .restoreVersion({ collection: slug, id: older, draft, ...staff })
          .then(() => '')
          .catch((error: Error) => error.message)
        if (refusal) expect(refusal).toMatch(/adresei/)
        for (const latest of [false, true])
          expect(await kept(latest), `draft ${draft}, latest ${latest}`).toEqual(before)
      }
    },
  )

  it('lets the admin create and publish a complete question', async () => {
    const product = await payload.create({
      collection: 'finance-products',
      data: { title: 'ZZ panel admin', slug: 'zz-panel-admin', key: 'zz-panel-admin' } as never,
      draft: true,
    })
    created.push({ collection: 'finance-products', id: product.id })
    const question = await payload.create({
      collection: 'finance-questions',
      data: {
        title: 'ZZ admin question',
        slug: 'zz-admin-question',
        key: 'zz-admin-question',
        topic: 'cost',
        product: product.id,
        answer: 'Răspuns',
        factors: [{ text: 'unu' }, { text: 'doi' }],
      } as never,
      draft: true,
      overrideAccess: false,
      user: as(['admin']),
    })
    created.push({ collection: 'finance-questions', id: question.id })
    const published = await payload.update({
      collection: 'finance-questions',
      id: question.id,
      data: { _status: 'published' } as never,
      overrideAccess: false,
      user: as(['admin']),
    })
    expect(published._status).toBe('published')
  })

  it('lets the admin create a question, and will not let a department publish it unfinished', async () => {
    const question = await payload.create({
      collection: 'finance-questions',
      data: {
        title: 'ZZ panel unfinished',
        slug: 'zz-panel-unfinished',
        key: 'zz-panel-unfinished',
        answer: 'Răspuns',
        factors: [{ text: 'unu' }, { text: 'doi' }],
      } as never,
      draft: true,
      overrideAccess: false,
      user: as(['admin']),
    })
    created.push({ collection: 'finance-questions', id: question.id })
    await expect(
      payload.update({
        collection: 'finance-questions',
        id: question.id,
        data: { _status: 'published' } as never,
        overrideAccess: false,
        user: as(['ifn']),
      }),
    ).rejects.toThrow()
  })

  it('keeps the finance hub blocks and SEO when a department saves its form', async () => {
    const found = await payload.find({
      collection: 'pages',
      where: { path: { equals: '/finantare' } },
      limit: 1,
      depth: 0,
    })
    const hub = found.docs[0]
    const read = async (locale: 'ro' | 'all') =>
      (await payload.findByID({
        collection: 'pages',
        id: hub.id,
        locale,
        fallbackLocale: false,
        depth: 0,
        draft: true,
      })) as unknown as Record<string, unknown>
    await payload.update({
      collection: 'pages',
      id: hub.id,
      locale: 'ro',
      data: {
        faq: [{ question: 'ZZ?', answer: 'ZZ' }],
        seo: { title: 'ZZ hub seo' },
        _status: 'published',
      } as never,
    })
    const before = await read('all')
    const { data } = await formSubmit(payload, payload.collections.pages.config, await read('ro'), [
      'ifn',
    ])
    expect(data).not.toHaveProperty('seo')
    expect(data).not.toHaveProperty('faq')
    await payload.update({
      collection: 'pages',
      id: hub.id,
      locale: 'ro',
      data: { ...data, summary: 'ZZ rezumat', _status: 'published' } as never,
      overrideAccess: false,
      user: as(['ifn']),
    })
    const after = await read('all')
    for (const name of [
      'layout',
      'faq',
      'seo',
      'department',
      'path',
      'slug',
      'parent',
      'languages',
    ])
      expect(after[name], name).toEqual(before[name])
  })

  it('shows each department only its own requests', async () => {
    const lead = await payload.create({
      collection: 'leads',
      data: {
        type: 'motorina',
        name: 'ZZ panel lead',
        phone: '0700000000',
        email: 'zz-panel-lead@example.com',
        consent: true,
      } as never,
    })
    created.push({ collection: 'leads', id: lead.id })
    const ids = async (roles: string[]) =>
      (
        await payload.find({
          collection: 'leads',
          where: { id: { equals: lead.id } },
          overrideAccess: false,
          user: as(roles),
        })
      ).docs.map((d) => d.id)
    expect(await ids(['motorina'])).toEqual([lead.id])
    expect(await ids(['cereale'])).toEqual([])
    expect(await ids(['admin'])).toEqual([lead.id])
    await expect(
      payload.find({ collection: 'leads', overrideAccess: false, user: as(['continut']) }),
    ).rejects.toThrow()
  })

  it('keeps a department account to a username, with no email', async () => {
    // Signing in itself is checked against a real database in the deploy rehearsal: the
    // test environment cannot sign Payload's session token.
    const user = await payload.create({
      collection: 'users',
      data: { username: 'zz-panel-user', password: 'zz-panel-pass-1', roles: ['cereale'] } as never,
    })
    created.push({ collection: 'users', id: user.id })
    expect(user.email ?? null).toBeNull()
    await expect(
      payload.create({
        collection: 'users',
        data: { username: 'zz-panel-user', password: 'zz-panel-pass-2' } as never,
      }),
    ).rejects.toThrow()
  })

  it('lets an account read only itself, and only the admin hand out roles', async () => {
    const user = await payload.create({
      collection: 'users',
      data: {
        email: 'zz-panel-self@example.com',
        password: 'zz-panel-pass-1',
        roles: ['motorina'],
      },
    })
    created.push({ collection: 'users', id: user.id })
    const self = { ...user, collection: 'users' } as never
    const { docs } = await payload.find({ collection: 'users', overrideAccess: false, user: self })
    expect(docs.map((d) => d.id)).toEqual([user.id])
    const after = await payload.update({
      collection: 'users',
      id: user.id,
      data: { roles: ['admin'] },
      overrideAccess: false,
      user: self,
    })
    expect(after.roles).toEqual(['motorina'])
  })

  it('offers "edit this page" only to the department that owns it', async () => {
    const page = await payload.create({
      collection: 'pages',
      data: { title: 'ZZ panel here', slug: 'zz-panel-here' } as never,
    })
    created.push({ collection: 'pages', id: page.id })
    const req = (roles: string[]) =>
      ({ payload, user: as(roles), i18n: { language: 'ro' } }) as never

    // A new page outside the chart's segments is Conținut's.
    const content = await editLinksFor(req(['continut']), '/zz-panel-here')
    expect(content).toEqual([
      { label: 'Editează pagina', href: `/admin/collections/pages/${page.id}` },
    ])
    expect(await editLinksFor(req(['cereale']), '/zz-panel-here')).toEqual([])
    expect(await editLinksFor(req(['comercial']), '/magazin')).toEqual([
      { label: 'Editează pagina', href: '/admin/globals/shop-home' },
    ])
    expect(await editLinksFor(req(['cereale']), '/en/prices/wheat')).toEqual([])
    expect(await editLinksFor(req(['comercial']), '/en/prices/wheat')).toEqual([])
  })
})

describe('page finder links', () => {
  it('reads a pasted link as a locale and a path', () => {
    expect(parseLink('https://agrinvest.ro/magazin/erbicide/')).toEqual({
      locale: 'ro',
      path: '/magazin/erbicide',
    })
    expect(parseLink('https://www.agrinvest.ro/en/shop?x=1')).toEqual({
      locale: 'en',
      path: '/shop',
    })
    expect(parseLink('/ro/despre')).toEqual({ locale: 'ro', path: '/despre' })
    expect(parseLink('agrinvest.ro/')).toEqual({ locale: 'ro', path: '/' })
    expect(parseLink('ghid erbicidare')).toBeNull()
  })
})

describe('edit this page: what a public path shows', () => {
  it('follows the site routes in both languages', () => {
    expect(targetsFor('ro', '/')).toEqual([{ kind: 'page', path: '/' }])
    expect(targetsFor('ro', '/depozitare/uscare')).toEqual([
      { kind: 'page', path: '/depozitare/uscare' },
    ])
    expect(targetsFor('ro', '/magazin')).toEqual([{ kind: 'global', global: 'shop-home' }])
    expect(targetsFor('ro', '/magazin/erbicide')).toEqual([
      { kind: 'doc', collection: 'categories', slug: 'erbicide' },
    ])
    expect(targetsFor('en', '/shop/herbicides/wing-p')).toEqual([
      { kind: 'doc', collection: 'products', slug: 'wing-p' },
    ])
    expect(targetsFor('ro', '/magazin/producator/bayer')).toEqual([
      { kind: 'doc', collection: 'brands', slug: 'bayer' },
    ])
    expect(targetsFor('ro', '/magazin/cautare')).toEqual([])
    expect(targetsFor('ro', '/finantare/credit-investitii/utilaje')).toEqual([
      { kind: 'doc', collection: 'finance-products', slug: 'utilaje' },
    ])
    expect(targetsFor('en', '/financing/about-ifn')).toEqual([
      { kind: 'doc', collection: 'guides', slug: 'about-ifn', section: 'pagina-finantare' },
    ])
    expect(targetsFor('ro', '/finantare/ghiduri/glosar')).toEqual([
      { kind: 'doc', collection: 'guides', slug: 'glosar', section: 'finantare' },
    ])
    expect(targetsFor('ro', '/finantare/intrebari/dobanda')).toEqual([
      { kind: 'doc', collection: 'finance-questions', slug: 'dobanda' },
    ])
    expect(targetsFor('ro', '/ghiduri/protectia-plantelor/rapita')).toEqual([
      { kind: 'doc', collection: 'guides', slug: 'rapita', section: 'ghid' },
    ])
    expect(targetsFor('ro', '/stiri/zi/2026-11-15')).toEqual([])
    expect(targetsFor('ro', '/preturi/petrol-brent')).toEqual([])
    expect(targetsFor('ro', '/motorina')).toEqual([{ kind: 'list', collection: 'diesel-prices' }])
  })
})
