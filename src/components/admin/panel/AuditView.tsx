import type { AdminViewServerProps, Payload, Where } from 'payload'
import { DefaultTemplate } from '@payloadcms/next/templates'
import { Gutter } from '@payloadcms/ui'
import React from 'react'

import { adminRequest, departments, type DepartmentRole } from '@/access/departments'
import { auditActions } from '@/collections/AuditLog'
import type { Change } from '@/lib/audit/diff'
import { daysAgo, deviceOf } from '@/lib/audit/device'
import { loadHistory, withVersionChanges, type PastEvent } from '@/lib/audit/history'
import { configOf, editHref, langOf, pick, type PanelLang } from '@/lib/panel/sections'

const PER_PAGE = 50
const SUMMARY_DAYS = 30

const text = {
  title: { ro: 'Jurnal activitate', en: 'Activity log' },
  intro: {
    ro: 'Cine s-a autentificat în panou și ce a schimbat: fiecare salvare, publicare și ștergere, cu textul de dinainte și de după.',
    en: 'Who signed in to the panel and what they changed: every save, publish and delete, with the text before and after.',
  },
  noAccess: {
    ro: 'Jurnalul îl vede doar administratorul general.',
    en: 'Only the general administrator sees the log.',
  },
  tabs: {
    changes: { ro: 'Modificări', en: 'Changes' },
    logins: { ro: 'Autentificări', en: 'Sign-ins' },
    history: { ro: 'Înainte de jurnal', en: 'Before the log' },
  },
  accounts: { ro: 'Conturi', en: 'Accounts' },
  account: { ro: 'Cont', en: 'Account' },
  department: { ro: 'Departament', en: 'Department' },
  lastLogin: { ro: 'Ultima autentificare', en: 'Last sign-in' },
  loginsN: { ro: `Autentificări (${SUMMARY_DAYS} zile)`, en: `Sign-ins (${SUMMARY_DAYS} days)` },
  changesN: { ro: `Modificări (${SUMMARY_DAYS} zile)`, en: `Changes (${SUMMARY_DAYS} days)` },
  failedN: {
    ro: `Încercări eșuate de autentificare în ultimele ${SUMMARY_DAYS} de zile`,
    en: `Failed sign-in attempts in the last ${SUMMARY_DAYS} days`,
  },
  never: { ro: 'niciodată', en: 'never' },
  allUsers: { ro: 'Toate conturile', en: 'All accounts' },
  when: { ro: 'Când', en: 'When' },
  who: { ro: 'Cine', en: 'Who' },
  what: { ro: 'Ce', en: 'What' },
  where: { ro: 'Unde', en: 'Where' },
  details: { ro: 'Detalii', en: 'Details' },
  ip: { ro: 'IP', en: 'IP' },
  device: { ro: 'Dispozitiv', en: 'Device' },
  empty: { ro: 'Nimic de arătat aici încă.', en: 'Nothing to show here yet.' },
  draft: { ro: 'ciornă', en: 'draft' },
  published: { ro: 'publicat', en: 'published' },
  listChanged: { ro: 'lista a fost schimbată', en: 'the list changed' },
  emptyValue: { ro: '(gol)', en: '(empty)' },
  moreChanges: { ro: 'câmpuri schimbate', en: 'fields changed' },
  locked: { ro: 'cont blocat', en: 'account locked' },
  typed: { ro: 'nume introdus', en: 'name typed' },
  prev: { ro: '← Mai noi', en: '← Newer' },
  next: { ro: 'Mai vechi →', en: 'Older →' },
  page: { ro: 'Pagina', en: 'Page' },
  historyNote: {
    ro: 'Înainte de pornirea jurnalului nu s-a înregistrat cine a făcut o modificare. Aici sunt reconstituite din baza de date: versiunile salvate (cu ce s-a schimbat față de versiunea anterioară), orele de creare și de modificare ale celorlalte secțiuni și autentificările pe care sistemul le mai păstrează pe fiecare cont (cele expirate se șterg la următoarea autentificare). Multe documente salvate în aceleași secunde sunt grupate: acelea sunt importuri și actualizări automate la publicarea site-ului, nu muncă în panou.',
    en: 'Before the log started, nobody recorded who made a change. These rows are rebuilt from the database: saved versions (with what changed against the version before), the created and changed times of the other sections, and the sign-ins the system still keeps on each account (expired ones are dropped at the next sign-in). Many documents saved within the same seconds are grouped: those are automatic imports and updates at a site deploy, not work in the panel.',
  },
  logStart: { ro: 'Jurnalul înregistrează din', en: 'The log records from' },
  notStarted: { ro: 'Jurnalul nu are încă nicio înregistrare.', en: 'The log has no entries yet.' },
  unknownAuthor: { ro: 'autor neînregistrat', en: 'author not recorded' },
  batch: {
    ro: 'documente salvate deodată (import automat)',
    en: 'documents saved at once (automatic import)',
  },
  created: { ro: 'Adăugare', en: 'Created' },
  changed: { ro: 'Modificare', en: 'Changed' },
  login: { ro: 'Autentificare', en: 'Sign-in' },
  batchLabel: { ro: 'Import', en: 'Import' },
  global: { ro: 'setări site', en: 'site settings' },
  firstVersion: { ro: 'prima versiune', en: 'first version' },
} as const

type Tab = 'changes' | 'logins' | 'history'
type LogRow = {
  id: number
  action: string
  user?: number | { id: number } | null
  userName?: string | null
  roles?: string | null
  section?: string | null
  docId?: string | null
  docTitle?: string | null
  locale?: string | null
  draft?: boolean | null
  changes?: Change[] | null
  ip?: string | null
  agent?: string | null
  createdAt: string
}
type Account = {
  id: number
  name: string
  roles: string[]
  sessions: { createdAt?: string }[]
}

const changeActions = ['create', 'update', 'publish', 'unpublish', 'delete']
const loginActions = ['login', 'login-failed', 'logout']

const formatter = (lang: PanelLang) =>
  new Intl.DateTimeFormat(lang === 'ro' ? 'ro-RO' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Bucharest',
  })

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

function roleNames(roles: string | string[] | null | undefined, lang: PanelLang) {
  const list = Array.isArray(roles) ? roles : (roles ?? '').split(',').map((r) => r.trim())
  return list
    .filter(Boolean)
    .map((r) =>
      r === 'admin'
        ? 'Administrator'
        : r in departments
          ? pick(departments[r as DepartmentRole].label, lang)
          : r,
    )
    .join(', ')
}

function sectionLabel(payload: Payload, slug: string | null | undefined, lang: PanelLang) {
  if (!slug) return ''
  const global = payload.config.globals.find((g) => g.slug === slug)
  if (global) return `${pick(global.label, lang, slug)} (${text.global[lang]})`
  const config = configOf(payload, slug)
  return config ? pick(config.labels?.plural, lang, slug) : slug
}

/** "Title › Romanian" for `title.ro`; the first part from the field's own label. */
function fieldLabel(
  payload: Payload,
  section: string | null | undefined,
  path: string,
  lang: PanelLang,
) {
  if (path === 'password') return lang === 'ro' ? 'Parola' : 'Password'
  const [first, ...rest] = path.split('.')
  const global = payload.config.globals.find((g) => g.slug === section)
  const fields = global
    ? global.flattenedFields
    : section
      ? configOf(payload, section)?.flattenedFields
      : undefined
  const field = fields?.find((f) => f.name === first) as { label?: unknown } | undefined
  const head = field?.label ? pick(field.label, lang, first) : first
  const tail = rest.map((p) => (p === 'ro' ? 'RO' : p === 'en' ? 'EN' : p))
  return [head, ...tail].join(' › ')
}

function Changes({
  changes,
  payload,
  section,
  lang,
}: {
  changes?: Change[] | null
  payload: Payload
  section?: string | null
  lang: PanelLang
}) {
  if (!changes?.length) return null
  const list = (
    <ul className="audit__changes">
      {changes.map((c) => (
        <li key={c.field}>
          <span className="audit__field">{fieldLabel(payload, section, c.field, lang)}</span>
          {c.list ? (
            <span className="audit__note">{text.listChanged[lang]}</span>
          ) : (
            <>
              <del className="audit__before">{c.before ?? text.emptyValue[lang]}</del>
              <ins className="audit__after">{c.after ?? text.emptyValue[lang]}</ins>
            </>
          )}
        </li>
      ))}
    </ul>
  )
  if (changes.length <= 3) return list
  return (
    <details className="audit__more">
      <summary>
        {changes.length} {text.moreChanges[lang]}
      </summary>
      {list}
    </details>
  )
}

export async function AuditView(props: AdminViewServerProps) {
  const { initPageResult, searchParams, params } = props
  const { req, permissions, visibleEntities, locale } = initPageResult
  const { payload } = req
  const lang = langOf(req)
  const template = (children: React.ReactNode) => (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={payload}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={req.user ?? undefined}
      visibleEntities={visibleEntities}
    >
      <Gutter className="panel audit">{children}</Gutter>
    </DefaultTemplate>
  )

  if (!adminRequest(req)) return template(<p className="panel__notice">{text.noAccess[lang]}</p>)

  const adminRoute = payload.config.routes.admin
  const tabParam = one(searchParams?.tab as string | undefined)
  const tab: Tab = tabParam === 'logins' || tabParam === 'history' ? tabParam : 'changes'
  const page = Math.max(1, Number(one(searchParams?.page as string | undefined)) || 1)
  const userFilter = Number(one(searchParams?.user as string | undefined)) || undefined
  const date = formatter(lang)
  const when = (v?: string | null) => (v ? date.format(new Date(v)) : '')
  const href = (next: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams()
    const merged = { tab, user: userFilter, ...next }
    for (const [k, v] of Object.entries(merged)) if (v !== undefined) q.set(k, String(v))
    return `${adminRoute}/jurnal?${q}`
  }

  // The accounts, with the sign-ins Payload keeps on them.
  const accounts: Account[] = (
    await payload.find({
      collection: 'users',
      limit: 200,
      depth: 0,
      sort: 'name',
      overrideAccess: true,
      showHiddenFields: true,
      select: { name: true, username: true, email: true, roles: true, sessions: true } as never,
    })
  ).docs.map((u) => {
    const doc = u as unknown as Record<string, unknown>
    return {
      id: doc.id as number,
      name: String(doc.name || doc.username || doc.email || `#${doc.id}`),
      roles: (doc.roles as string[] | null) ?? [],
      sessions: (doc.sessions as { createdAt?: string }[] | null) ?? [],
    }
  })

  const since = daysAgo(SUMMARY_DAYS)
  const [recent, first] = await Promise.all([
    payload.find({
      collection: 'audit-log',
      where: { createdAt: { greater_than: since } },
      limit: 10_000,
      depth: 0,
      pagination: false,
      overrideAccess: true,
      select: { action: true, user: true, createdAt: true } as never,
    }),
    payload.find({
      collection: 'audit-log',
      sort: 'createdAt',
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: { createdAt: true } as never,
    }),
  ])
  const logStart = (first.docs[0] as unknown as LogRow | undefined)?.createdAt
  const userId = (u: LogRow['user']) => (typeof u === 'object' && u ? u.id : u)
  const summary = accounts.map((a) => {
    const rows = (recent.docs as unknown as LogRow[]).filter((r) => userId(r.user) === a.id)
    const loginTimes = [
      ...rows.filter((r) => r.action === 'login').map((r) => r.createdAt),
      ...a.sessions.map((s) => s.createdAt ?? ''),
    ].filter(Boolean)
    return {
      ...a,
      last: loginTimes.sort().at(-1),
      logins: rows.filter((r) => r.action === 'login').length,
      changes: rows.filter((r) => changeActions.includes(r.action)).length,
    }
  })
  const failed = (recent.docs as unknown as LogRow[]).filter(
    (r) => r.action === 'login-failed',
  ).length

  const actionLabel = (value: string) =>
    pick(auditActions.find((a) => a.value === value)?.label, lang, value)
  const userLink = (row: {
    user?: LogRow['user']
    userName?: string | null
    roles?: string | null
  }) => {
    const id = userId(row.user)
    return (
      <>
        <strong>{row.userName ?? (id ? `#${id}` : '—')}</strong>
        {row.roles && <span className="audit__muted">{roleNames(row.roles, lang)}</span>}
      </>
    )
  }

  let body: React.ReactNode
  let pages = 1

  if (tab === 'history') {
    const all = await loadHistory(payload, logStart ?? new Date().toISOString())
    const filtered = userFilter
      ? all.filter((e) => e.kind === 'login' && e.docId === String(userFilter))
      : all
    pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
    const rows = await withVersionChanges(
      payload,
      filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    )
    const kindLabel = (e: PastEvent) =>
      e.kind === 'login'
        ? text.login[lang]
        : e.kind === 'create'
          ? text.created[lang]
          : e.kind === 'batch'
            ? text.batchLabel[lang]
            : text.changed[lang]
    body = (
      <>
        <p className="audit__note-box">{text.historyNote[lang]}</p>
        <Table
          lang={lang}
          empty={rows.length === 0}
          head={[
            text.when[lang],
            text.who[lang],
            text.what[lang],
            text.where[lang],
            text.details[lang],
          ]}
        >
          {rows.map((e) => (
            <tr key={e.key}>
              <td className="audit__time">
                {e.kind === 'batch' && e.from && e.from !== e.at ? `${when(e.from)} – ` : ''}
                {when(e.at)}
              </td>
              <td>
                {e.kind === 'login' ? (
                  <strong>{e.userName}</strong>
                ) : (
                  <span className="audit__muted">{text.unknownAuthor[lang]}</span>
                )}
              </td>
              <td>
                <span
                  className={`audit__badge audit__badge--${e.kind === 'batch' ? 'system' : e.kind}`}
                >
                  {kindLabel(e)}
                </span>
              </td>
              <td>
                {e.kind === 'login' ? null : (
                  <>
                    <span className="audit__muted">{sectionLabel(payload, e.section, lang)}</span>
                    {e.docId && e.kind !== 'batch' && configOf(payload, e.section) ? (
                      <a href={editHref(adminRoute, e.section, e.docId)}>
                        {e.docTitle ?? `#${e.docId}`}
                      </a>
                    ) : null}
                  </>
                )}
              </td>
              <td>
                {e.kind === 'batch' && (
                  <span className="audit__note">
                    {e.count} {text.batch[lang]}
                  </span>
                )}
                {e.status && (
                  <span className="audit__muted">
                    {e.status === 'published' ? text.published[lang] : text.draft[lang]}
                  </span>
                )}
                {e.kind === 'create' && e.versioned && (
                  <span className="audit__muted">{text.firstVersion[lang]}</span>
                )}
                <Changes changes={e.changes} payload={payload} section={e.section} lang={lang} />
              </td>
            </tr>
          ))}
        </Table>
      </>
    )
  } else {
    const where: Where = {
      and: [
        { action: { in: tab === 'logins' ? loginActions : changeActions } },
        ...(userFilter ? [{ user: { equals: userFilter } }] : []),
      ],
    }
    const result = await payload.find({
      collection: 'audit-log',
      where,
      sort: '-createdAt',
      limit: PER_PAGE,
      page,
      depth: 0,
      overrideAccess: true,
    })
    pages = result.totalPages || 1
    const rows = result.docs as unknown as LogRow[]
    body =
      tab === 'logins' ? (
        <Table
          lang={lang}
          empty={rows.length === 0}
          head={[
            text.when[lang],
            text.who[lang],
            text.what[lang],
            text.ip[lang],
            text.device[lang],
          ]}
        >
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="audit__time">{when(r.createdAt)}</td>
              <td>
                {r.action === 'login-failed' ? (
                  <>
                    <strong>{r.userName ?? '—'}</strong>
                    <span className="audit__muted">{text.typed[lang]}</span>
                  </>
                ) : (
                  userLink(r)
                )}
              </td>
              <td>
                <span className={`audit__badge audit__badge--${r.action}`}>
                  {actionLabel(r.action)}
                </span>
                {r.docTitle === 'locked' && (
                  <span className="audit__muted">{text.locked[lang]}</span>
                )}
              </td>
              <td className="audit__mono">{r.ip}</td>
              <td>{deviceOf(r.agent)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <Table
          lang={lang}
          empty={rows.length === 0}
          head={[
            text.when[lang],
            text.who[lang],
            text.what[lang],
            text.where[lang],
            text.details[lang],
          ]}
        >
          {rows.map((r) => {
            const isCollection = Boolean(r.section && configOf(payload, r.section))
            return (
              <tr key={r.id}>
                <td className="audit__time">{when(r.createdAt)}</td>
                <td>{userLink(r)}</td>
                <td>
                  <span className={`audit__badge audit__badge--${r.action}`}>
                    {actionLabel(r.action)}
                  </span>
                  {r.draft && r.action === 'update' && (
                    <span className="audit__muted">{text.draft[lang]}</span>
                  )}
                </td>
                <td>
                  <span className="audit__muted">
                    {sectionLabel(payload, r.section, lang)}
                    {r.locale ? ` · ${r.locale.toUpperCase()}` : ''}
                  </span>
                  {r.docId && isCollection && r.action !== 'delete' ? (
                    <a href={editHref(adminRoute, r.section!, r.docId, r.locale ?? undefined)}>
                      {r.docTitle ?? `#${r.docId}`}
                    </a>
                  ) : r.docId ? (
                    <span>{r.docTitle ?? `#${r.docId}`}</span>
                  ) : r.section && !isCollection ? (
                    <a href={`${adminRoute}/globals/${r.section}`}>
                      {sectionLabel(payload, r.section, lang)}
                    </a>
                  ) : null}
                </td>
                <td>
                  <Changes changes={r.changes} payload={payload} section={r.section} lang={lang} />
                </td>
              </tr>
            )
          })}
        </Table>
      )
  }

  return template(
    <>
      <header className="audit__head">
        <h1 className="audit__title">{text.title[lang]}</h1>
        <p className="audit__intro">{text.intro[lang]}</p>
        <p className="audit__muted">
          {logStart ? `${text.logStart[lang]} ${when(logStart)}.` : text.notStarted[lang]}
        </p>
      </header>

      <section className="audit__accounts">
        <h2>{text.accounts[lang]}</h2>
        <table className="audit__table">
          <thead>
            <tr>
              <th>{text.account[lang]}</th>
              <th>{text.department[lang]}</th>
              <th>{text.lastLogin[lang]}</th>
              <th>{text.loginsN[lang]}</th>
              <th>{text.changesN[lang]}</th>
            </tr>
          </thead>
          <tbody>
            {summary.map((a) => (
              <tr key={a.id} className={userFilter === a.id ? 'is-active' : undefined}>
                <td>
                  <a href={href({ user: a.id, page: undefined })}>{a.name}</a>
                </td>
                <td>{roleNames(a.roles, lang)}</td>
                <td className="audit__time">{a.last ? when(a.last) : text.never[lang]}</td>
                <td>{a.logins}</td>
                <td>{a.changes}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {failed > 0 && (
          <p className="audit__warning">
            {text.failedN[lang]}: <strong>{failed}</strong>
          </p>
        )}
      </section>

      <nav className="audit__tabs" aria-label={text.title[lang]}>
        {(['changes', 'logins', 'history'] as const).map((t) => (
          <a
            key={t}
            href={href({ tab: t, page: undefined })}
            className={t === tab ? 'is-active' : undefined}
            aria-current={t === tab ? 'page' : undefined}
          >
            {text.tabs[t][lang]}
          </a>
        ))}
        {userFilter && (
          <a className="audit__clear" href={href({ user: undefined, page: undefined })}>
            × {accounts.find((a) => a.id === userFilter)?.name} · {text.allUsers[lang]}
          </a>
        )}
      </nav>

      {body}

      {pages > 1 && (
        <nav className="audit__pages">
          {page > 1 ? <a href={href({ page: page - 1 })}>{text.prev[lang]}</a> : <span />}
          <span className="audit__muted">
            {text.page[lang]} {page} / {pages}
          </span>
          {page < pages ? <a href={href({ page: page + 1 })}>{text.next[lang]}</a> : <span />}
        </nav>
      )}
    </>,
  )
}

function Table({
  head,
  empty,
  lang,
  children,
}: {
  head: string[]
  empty: boolean
  lang: PanelLang
  children: React.ReactNode
}) {
  if (empty) return <p className="audit__muted">{text.empty[lang]}</p>
  return (
    <div className="audit__scroll">
      <table className="audit__table audit__table--log">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
