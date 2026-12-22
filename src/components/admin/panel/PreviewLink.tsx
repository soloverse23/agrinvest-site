'use client'

import {
  Button,
  useConfig,
  useDocumentInfo,
  useForm,
  useFormModified,
  useFormProcessing,
  useLivePreviewContext,
  useLocale,
  useTranslation,
} from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useState } from 'react'

/**
 * "Previzualizare" on the edit screen, next to "Salvează ciorna" and in the same style. One
 * press saves unsaved changes as a draft, exactly as that button does, then opens the page
 * with them. If the save fails, Payload shows why and no preview opens.
 */
export function PreviewLink() {
  const { previewURL } = useLivePreviewContext()
  const modified = useFormModified()
  const processing = useFormProcessing()
  const { submit } = useForm()
  const { id, collectionSlug, setUnpublishedVersionCount } = useDocumentInfo()
  const { code: locale } = useLocale()
  const { config } = useConfig()
  const { i18n } = useTranslation()
  const [busy, setBusy] = useState(false)
  if (!previewURL || !collectionSlug || !id) return null
  const en = i18n.language === 'en'

  const open = async () => {
    // Opened in the click itself: browsers block a tab opened after waiting for the save.
    const tab = window.open('', '_blank')
    const show = () => {
      if (tab) tab.location.href = previewURL
      else window.location.assign(previewURL)
    }
    if (!modified) return show()

    if (tab) tab.document.body.textContent = en ? 'Saving the draft…' : 'Se salvează ciorna…'
    setBusy(true)
    try {
      const saved = await submit({
        action: formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}/${id}?locale=${locale}&depth=0&fallback-locale=null&draft=true`,
        }),
        method: 'PATCH',
        overrides: { _status: 'draft' },
        skipValidation: true,
      })
      if (saved && saved.res.ok) {
        setUnpublishedVersionCount((count) => count + 1)
        show()
      } else tab?.close()
    } catch {
      tab?.close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      buttonStyle="secondary"
      className="panel-preview"
      disabled={busy || processing}
      id="preview-button"
      margin={false}
      onClick={() => void open()}
      size="medium"
      type="button"
    >
      {en ? 'Preview' : 'Previzualizare'}
    </Button>
  )
}
