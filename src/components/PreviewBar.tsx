import type { Locale } from '@/i18n/config'
import type { Previewable } from '@/lib/preview/collections'

const text = {
  draft: { ro: 'Previzualizare: textul nu este public', en: 'Preview: this text is not public' },
  published: {
    ro: 'Previzualizare: nu există modificări nepublicate, vedeți textul public',
    en: 'Preview: there are no unpublished changes, this is the public text',
  },
  edit: { ro: 'Înapoi la editare', en: 'Back to editing' },
  exit: { ro: 'Ieșiți din previzualizare', en: 'Leave the preview' },
}

/**
 * The thin bar on a previewed page, shown only to the staff account the preview was checked
 * for. Plain anchors: a prefetched link to the exit route would end the preview by itself.
 */
export function PreviewBar({
  locale,
  collection,
  id,
  draft,
}: {
  locale: Locale
  collection: Previewable
  id: number
  draft: boolean
}) {
  return (
    <aside className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 bg-forest px-4 py-2 text-small text-on-forest">
      <strong>{(draft ? text.draft : text.published)[locale]}</strong>
      <a
        className="underline underline-offset-2"
        href={`/admin/collections/${collection}/${id}?locale=${locale}`}
      >
        {text.edit[locale]}
      </a>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="underline underline-offset-2" href="/next/exit-preview">
        {text.exit[locale]}
      </a>
    </aside>
  )
}
