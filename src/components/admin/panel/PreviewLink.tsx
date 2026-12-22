'use client'

import { useFormModified, useLivePreviewContext, useTranslation } from '@payloadcms/ui'
import React from 'react'

/**
 * "Previzualizare" on the edit screen, as a labelled button instead of Payload's small icon.
 * It shows the last saved version, which the line beside it says.
 */
export function PreviewLink() {
  const { previewURL } = useLivePreviewContext()
  const modified = useFormModified()
  const { i18n } = useTranslation()
  if (!previewURL) return null
  const en = i18n.language === 'en'
  const note = modified
    ? en
      ? 'Save the draft first'
      : 'Salvați mai întâi ciorna'
    : en
      ? 'Shows the last saved draft'
      : 'Arată ultima ciornă salvată'
  return (
    <span className="panel-preview">
      <span className="panel-preview__note">{note}</span>
      <a className="panel-preview__link" href={previewURL} target="_blank" id="preview-button">
        {en ? 'Preview' : 'Previzualizare'}
      </a>
    </span>
  )
}
