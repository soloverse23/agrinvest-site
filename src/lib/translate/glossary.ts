/**
 * Terms the service must use. Most pairs are taken from text already on the site in both
 * languages (`data/finance`, mostly the glossary guide); `extravilan` and the loan instalment
 * were added by hand. A new term needs the same text or a person's decision.
 */
import type { Locale } from './types'

export type Term = Record<Locale, string>

const same = (word: string): Term => ({ ro: word, en: word })

export const glossary: Term[] = [
  same('Agrinvest Credit IFN'),
  same('IFN'),
  same('APIA'),
  same('AFIR'),
  same('BNR'),
  same('FGCR'),
  same('FNGCIMM'),
  same('ROBOR'),
  same('BISS'),
  same('CRISS'),
  same('DAE'),
  same('PFA'),
  { ro: 'adeverință APIA', en: 'APIA certificate' },
  { ro: 'avans APIA', en: 'APIA advance' },
  { ro: 'subvenții APIA', en: 'APIA subsidies' },
  { ro: 'credit de producție', en: 'production loan' },
  { ro: 'credit de investiții', en: 'investment loan' },
  { ro: 'fond de garantare', en: 'guarantee fund' },
  { ro: 'fidejusor', en: 'surety' },
  { ro: 'fidejusiune', en: 'suretyship' },
  { ro: 'gaj', en: 'pledge' },
  { ro: 'ipotecă', en: 'mortgage' },
  { ro: 'Registrul special', en: 'Special Register' },
  { ro: 'marjă de dobândă', en: 'interest margin' },
  { ro: 'dobândă variabilă', en: 'variable rate' },
  { ro: 'grafic de rambursare', en: 'repayment schedule' },
  { ro: 'perioadă de grație', en: 'grace period' },
  { ro: 'plată la recoltă', en: 'payment at harvest' },
  { ro: 'extravilan', en: 'outside built-up areas (extravilan)' },
  { ro: 'rata la credit', en: 'loan instalment' },
  { ro: 'rata creditului', en: 'loan instalment' },
]

const word = (term: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
    'iu',
  )

/** The terms that occur in the source texts. */
export const termsIn = (texts: string[], source: Locale): Term[] => {
  const all = texts.join('\n')
  return glossary.filter((term) => word(term[source]).test(all))
}
