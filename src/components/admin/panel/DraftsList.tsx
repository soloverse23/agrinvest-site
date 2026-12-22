import React from 'react'

import type { DraftRow } from '@/lib/panel/drafts'
import type { PanelLang } from '@/lib/panel/sections'

export const draftsText = {
  title: { ro: 'Ciorne', en: 'Drafts' },
  intro: {
    ro: 'Ce este salvat în panou și încă nepublicat. „Previzualizare” arată pagina cu textul salvat, fără să îl publice.',
    en: 'What is saved in the panel and not published yet. “Preview” shows the page with the saved text without publishing it.',
  },
  changed: {
    ro: 'Modificări nepublicate la pagini de pe site',
    en: 'Unpublished changes to pages on the site',
  },
  changedHint: {
    ro: 'Pe site este textul vechi; textul nou așteaptă în ciornă.',
    en: 'The site shows the old text; the new one waits in the draft.',
  },
  unpublished: { ro: 'Nepublicate încă', en: 'Not published yet' },
  unpublishedHint: {
    ro: 'Nu apar pe site: nu au fost publicate sau au fost retrase.',
    en: 'Not on the site: never published, or taken off.',
  },
  emptyChanged: {
    ro: 'Nu există modificări în așteptare. Tot ce vedeți pe site este la zi.',
    en: 'Nothing is waiting. What you see on the site is up to date.',
  },
  emptyUnpublished: { ro: 'Nu există ciorne aici.', en: 'No drafts here.' },
  preview: { ro: 'Previzualizare', en: 'Preview' },
  saved: { ro: 'Salvată', en: 'Saved' },
  by: { ro: 'de', en: 'by' },
  older: { ro: 'pe site: textul vechi', en: 'on the site: the old text' },
  notPublic: { ro: 'nu apare pe site', en: 'not on the site' },
  all: { ro: 'Vezi toate', en: 'See all' },
}

/** One group's rows: the title opens the edit form, "Previzualizare" the page with the draft. */
export function DraftsList({ rows, lang }: { rows: DraftRow[]; lang: PanelLang }) {
  return (
    <ul className="panel-drafts__rows">
      {rows.map((row) => (
        <li key={row.key} className="panel-drafts__row">
          <div className="panel-drafts__main">
            <a className="panel-drafts__title" href={row.href}>
              {row.title}
            </a>
            <span className="panel-drafts__meta">
              {row.type} · {draftsText.saved[lang]}{' '}
              <time dateTime={row.updatedAt}>{row.saved}</time> · {draftsText.by[lang]} {row.by}
            </span>
          </div>
          <span className={`panel-status panel-status--${row.published ? 'changed' : 'draft'}`}>
            {(row.published ? draftsText.older : draftsText.notPublic)[lang]}
          </span>
          {row.preview && (
            <a className="panel-preview__link" href={row.preview} target="_blank">
              {draftsText.preview[lang]}
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}
