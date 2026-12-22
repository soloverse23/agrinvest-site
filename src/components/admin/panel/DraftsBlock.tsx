import type { PayloadRequest } from 'payload'
import React from 'react'

import { draftRows, findDrafts } from '@/lib/panel/drafts'
import type { PanelLang } from '@/lib/panel/sections'

import { DraftsList, draftsText as t } from './DraftsList'

/** Rows on the first page: enough for a department's changes; the older drafts stay short. */
const CHANGED = 15
const UNPUBLISHED = 5

/** "Ciorne" near the top of the panel's first page. */
export async function DraftsBlock({ req, lang }: { req: PayloadRequest; lang: PanelLang }) {
  const drafts = await findDrafts(req, CHANGED)
  if (!drafts) return null
  const { changed, unpublished } = drafts
  const [changedRows, unpublishedRows] = await Promise.all([
    draftRows(req, changed.docs, true, lang),
    draftRows(req, unpublished.docs.slice(0, UNPUBLISHED), false, lang),
  ])
  const all = `${req.payload.config.routes.admin}/ciorne`
  return (
    <section id="ciorne" className="panel-drafts" aria-labelledby="ciorne-title">
      <h2 id="ciorne-title">
        {t.title[lang]}
        <span className="panel-card__count">{changed.total + unpublished.total}</span>
      </h2>
      <p className="panel-drafts__intro">{t.intro[lang]}</p>

      <h3>
        {t.changed[lang]} ({changed.total})
      </h3>
      {changed.total === 0 ? (
        <p className="panel-card__empty">{t.emptyChanged[lang]}</p>
      ) : (
        <DraftsList rows={changedRows} lang={lang} />
      )}
      {changed.total > changedRows.length && (
        <a className="panel-card__all" href={all}>
          {t.all[lang]} ({changed.total}) →
        </a>
      )}

      {unpublished.total > 0 && (
        <details className="panel-drafts__more">
          <summary>
            {t.unpublished[lang]} ({unpublished.total})
          </summary>
          <p className="panel-drafts__intro">{t.unpublishedHint[lang]}</p>
          <DraftsList rows={unpublishedRows} lang={lang} />
          {unpublished.total > unpublishedRows.length && (
            <a className="panel-card__all" href={`${all}#nepublicate`}>
              {t.all[lang]} ({unpublished.total}) →
            </a>
          )}
        </details>
      )}
    </section>
  )
}
