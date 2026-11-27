import type { I18nClient } from '@payloadcms/translations'
import React from 'react'

import { LogoMark } from '@ds/brand/LogoMark'

type Props = { i18n?: I18nClient }

const langOf = (i18n?: I18nClient) => (i18n?.language === 'en' ? 'en' : 'ro')

const text = {
  label: { ro: 'Panoul echipei', en: 'Team panel' },
  heading: { ro: 'Autentificare', en: 'Sign in' },
  hint: {
    ro: 'Folosește numele de utilizator și parola departamentului tău.',
    en: 'Use your department’s username and password.',
  },
  help: {
    ro: 'Ai uitat parola? Cere-i administratorului una nouă.',
    en: 'Forgot the password? Ask the administrator for a new one.',
  },
}

/** Login screen, left side: logo and panel name over a field photo (wide screens only). */
export function LoginAside({ i18n }: Props) {
  const lang = langOf(i18n)
  return (
    <aside className="login-aside" aria-hidden="false">
      <div className="login-aside__brand">
        <LogoMark title="" variant="mono" className="login-aside__mark" />
        <span>Agrinvest</span>
      </div>
      <p className="login-aside__label">{text.label[lang]}</p>
      <p className="login-aside__foot">agrinvest.ro</p>
    </aside>
  )
}

/** Login screen, above the form: a heading and who signs in with what. */
export function LoginIntro({ i18n }: Props) {
  const lang = langOf(i18n)
  return (
    <div className="login-intro">
      <h1>{text.heading[lang]}</h1>
      <p>{text.hint[lang]}</p>
    </div>
  )
}

/** Login screen, under the form. */
export function LoginHelp({ i18n }: Props) {
  return <p className="login-help">{text.help[langOf(i18n)]}</p>
}
