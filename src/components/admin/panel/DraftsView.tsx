import type { AdminViewServerProps } from 'payload'
import { DefaultTemplate } from '@payloadcms/next/templates'
import { Gutter } from '@payloadcms/ui'
import React from 'react'

import { draftRows, findDrafts } from '@/lib/panel/drafts'
import { langOf } from '@/lib/panel/sections'

import { DraftsList, draftsText as t } from './DraftsList'

const PER_PAGE = 50

const text = {
  none: {
    ro: 'Contul dumneavoastră nu are secțiuni cu ciorne.',
    en: 'Your account has no section with drafts.',
  },
  newer: { ro: '← Mai noi', en: '← Newer' },
  older: { ro: 'Mai vechi →', en: 'Older →' },
  page: { ro: 'Pagina', en: 'Page' },
}

/** `/admin/ciorne`: every draft the account may edit, both groups, page by page. */
export async function DraftsView(props: AdminViewServerProps) {
  const { initPageResult, searchParams, params } = props
  const { req, permissions, visibleEntities, locale } = initPageResult
  const lang = langOf(req)
  const page = Math.max(1, Math.floor(Number(searchParams?.page)) || 1)
  const drafts = await findDrafts(req, page * PER_PAGE)
  const from = (page - 1) * PER_PAGE
  const groups = drafts
    ? await Promise.all(
        (
          [
            ['modificari', drafts.changed, true, t.changed, t.changedHint, t.emptyChanged],
            [
              'nepublicate',
              drafts.unpublished,
              false,
              t.unpublished,
              t.unpublishedHint,
              t.emptyUnpublished,
            ],
          ] as const
        ).map(async ([id, group, published, title, hint, empty]) => ({
          id,
          total: group.total,
          title,
          hint,
          empty,
          rows: await draftRows(req, group.docs.slice(from), published, lang),
        })),
      )
    : []
  const pages = Math.max(1, ...groups.map((g) => Math.ceil(g.total / PER_PAGE)))
  const href = (n: number) => `${req.payload.config.routes.admin}/ciorne?page=${n}`

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={req.payload}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={req.user ?? undefined}
      visibleEntities={visibleEntities}
    >
      <Gutter className="panel">
        <section className="panel-drafts">
          <h1>{t.title[lang]}</h1>
          <p className="panel-drafts__intro">{t.intro[lang]}</p>
          {!drafts && <p className="panel__notice">{text.none[lang]}</p>}
          {groups.map((g) => (
            <div key={g.id} id={g.id}>
              <h2>
                {g.title[lang]} ({g.total})
              </h2>
              <p className="panel-drafts__intro">{g.hint[lang]}</p>
              {g.total === 0 ? (
                <p className="panel-card__empty">{g.empty[lang]}</p>
              ) : (
                <DraftsList rows={g.rows} lang={lang} />
              )}
            </div>
          ))}
          {pages > 1 && (
            <p className="panel-drafts__pages">
              {page > 1 && <a href={href(page - 1)}>{text.newer[lang]}</a>}
              <span>
                {text.page[lang]} {page} / {pages}
              </span>
              {page < pages && <a href={href(page + 1)}>{text.older[lang]}</a>}
            </p>
          )}
        </section>
      </Gutter>
    </DefaultTemplate>
  )
}
