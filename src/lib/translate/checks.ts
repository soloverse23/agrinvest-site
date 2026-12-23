/**
 * What a translation may never change: numbers, percentages, money, dates, links, `{{KEY}}`
 * facts and tags. Both languages' formats are read as the same value (`1.000 lei` = `1,000 lei`,
 * `10,5%` = `10.5%`, `15 ianuarie 2026` = `15 January 2026`). A failed check stops the whole
 * document: a wrong number on a credit page is worse than a page not yet translated.
 */
import type { Locale } from './types'

export type CheckName = 'empty' | 'facts' | 'tags' | 'links' | 'numbers' | 'currency'

const months: Record<Locale, string[]> = {
  ro: [
    'ianuarie|ian\\.',
    'februarie|feb\\.',
    'martie',
    'aprilie|apr\\.',
    'mai',
    'iunie|iun\\.',
    'iulie|iul\\.',
    'august|aug\\.',
    'septembrie|sept\\.',
    'octombrie|oct\\.',
    'noiembrie|nov\\.',
    'decembrie|dec\\.',
  ],
  en: [
    'January|Jan',
    'February|Feb',
    'March|Mar',
    'April|Apr',
    'May',
    'June|Jun',
    'July|Jul',
    'August|Aug',
    'September|Sept|Sep',
    'October|Oct',
    'November|Nov',
    'December|Dec',
  ],
}

/** A month's name in full or short, as a source for the patterns below. */
const anyMonth = (l: Locale) => `(?<![\\p{L}])(?:${months[l].join('|')})`

/** After `mai`, these make it "more": `mai mulți`, `mai mare`, `mai puțin`. */
const moreNotMay = [
  'mult(?:ă|e)?|mulți|puțin(?:ă|i|e)?',
  'mare|mari|mic(?:ă|i)?|bun(?:ă|i|e)?|bine|devreme|apoi|degrabă|ales',
  'târzi(?:u|e|i)|repede|rapid(?:ă|e)?|rapizi|încet|scurt(?:ă|i|e)?|lung(?:ă|i)?',
  'ușor|ușoară|ușori|ușoare|greu|grea|grei|grele|vechi|veche|nou(?:ă)?|noi',
  'scăzut(?:ă|e)?|scăzuți|ridicat(?:ă|e)?|ridicați|înalt(?:ă|e)?|înalți|jos|joasă|joși|joase',
  'ieftin(?:ă|i|e)?|scump(?:ă|i|e)?|simplu|simplă|simpli|simple|sigur(?:ă|i|e)?',
  'important(?:ă|e)?|importanți|aproape|departe|exact|clar|avantajos|avantajoasă',
].join('|')

/** `mai` also means "more" and `May` is a verb: they count only where they read as the month. */
const ambiguousMay: Record<Locale, RegExp> = {
  ro: new RegExp(
    `(?<![\\p{L}])(?:` +
      [
        `(?:(?<=\\d\\s)|(?<=(?:în|luna|până în|din) )|(?<=${anyMonth('ro')} și )|(?<=${anyMonth('ro')}\\s?[-–]\\s?))mai(?![\\p{L}])`,
        `mai(?=\\s(?:19|20)\\d\\d|\\s?[-–]\\s?${anyMonth('ro')}(?![\\p{L}]))`,
      ].join('|') +
      `)(?!\\s+(?:${moreNotMay})(?![\\p{L}]))`,
    'giu',
  ),
  en: new RegExp(
    `(?<![\\p{L}])(?:` +
      [
        `(?:(?<=\\d(?:st|nd|rd|th)?\\s)|(?<=(?:[Ii]n|[Bb]y|[Uu]ntil|[Ff]rom|[Oo]f|[Ss]ince|[Bb]efore|[Aa]fter|and) )|(?<=${anyMonth('en')}\\s?[-–]\\s?))May(?![\\p{L}])`,
        `May(?=\\s\\d|\\s?[-–]\\s?${anyMonth('en')}(?![\\p{L}]))`,
      ].join('|') +
      `)`,
    'gu',
  ),
}

const tagPattern = /<\/?\d+\/?>/g
const factPattern = /\{\{[^{}]*\}\}/g
const linkPattern = /(?:https?:\/\/|www\.)[^\s<>()"']*[^\s<>()"'.,;:]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g

const found = (text: string, pattern: RegExp) => text.match(pattern) ?? []
const same = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join(' ') === [...b].sort().join(' ')

function monthTokens(text: string, locale: Locale): { rest: string; tokens: string[] } {
  const tokens: string[] = []
  let rest = text
  // May first: it can depend on the month written before it (`aprilie și mai`).
  for (const i of [4, 0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11]) {
    const names = months[locale][i]
    const pattern =
      i === 4
        ? ambiguousMay[locale]
        : new RegExp(`(?<![\\p{L}])(?:${names})(?![\\p{L}])`, locale === 'ro' ? 'giu' : 'gu')
    rest = rest.replace(pattern, () => {
      tokens.push(`month:${i + 1}`)
      return ' '
    })
  }
  return { rest, tokens }
}

const currencyWords: Record<string, string> = {
  lei: 'lei',
  leu: 'lei',
  ron: 'lei',
  euro: 'eur',
  euros: 'eur',
  eur: 'eur',
  '€': 'eur',
  usd: 'usd',
  $: 'usd',
  dolari: 'usd',
  dollars: 'usd',
}
const currencyPattern =
  /(?<![\p{L}])(?:lei|leu|RON|euros?|EUR|USD|dolari|dollars)(?![\p{L}])|€|\$/giu

const scales: Record<Locale, [RegExp, number][]> = {
  ro: [
    [/^\s*(?:de\s+)?(?:mii|mie)(?![\p{L}])/iu, 1e3],
    [/^\s*(?:de\s+)?(?:milioane|milion|mil\.)(?![\p{L}])/iu, 1e6],
    [/^\s*(?:de\s+)?(?:miliarde|miliard|mld\.)(?![\p{L}])/iu, 1e9],
  ],
  en: [
    [/^[\s-]*thousand(?![\p{L}])/iu, 1e3],
    [/^[\s-]*million(?![\p{L}])/iu, 1e6],
    [/^[\s-]*(?:billion|bn)(?![\p{L}])/iu, 1e9],
  ],
}

const numberPattern: Record<Locale, RegExp> = {
  ro: /\d{1,3}(?:[.\u00a0\u202f]\d{3})+(?!\d)(?:,\d+)?|\d+(?:,\d+)?/g,
  en: /\d{1,3}(?:[,\u00a0\u202f]\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?/g,
}

const toNumber = (raw: string, locale: Locale) =>
  Number(
    locale === 'ro'
      ? raw.replace(/[.\u00a0\u202f]/g, '').replace(',', '.')
      : raw.replace(/[,\u00a0\u202f]/g, ''),
  )

/** Every number with its unit, and every month, as comparable tokens. */
export function figuresOf(text: string, locale: Locale): string[] {
  let clean = text.replace(factPattern, ' ').replace(tagPattern, ' ').replace(linkPattern, ' ')
  // 31.12.2028 and 2028-12-31 read like "31 December 2028".
  const tokens: string[] = []
  const date = (d: string, m: string, y: string) => {
    tokens.push(`month:${Number(m)}`)
    return ` ${Number(d)} ; ${y} `
  }
  clean = clean
    .replace(/(?<![\d.])(\d{1,2})[./](\d{1,2})[./]((?:19|20)\d\d)(?![\d])/g, (_, d, m, y) =>
      date(d, m, y),
    )
    .replace(/(?<!\d)((?:19|20)\d\d)-(\d\d)-(\d\d)(?!\d)/g, (_, y, m, d) => date(d, m, y))
  const named = monthTokens(clean, locale)
  clean = named.rest
  tokens.push(...named.tokens)

  for (const match of clean.matchAll(numberPattern[locale])) {
    let value = toNumber(match[0], locale)
    let after = clean.slice(match.index + match[0].length)
    for (const [pattern, factor] of scales[locale]) {
      const scale = pattern.exec(after)
      if (scale) {
        value *= factor
        after = after.slice(scale[0].length)
        break
      }
    }
    let unit = ''
    if (/^\s*(?:%|la sută(?![\p{L}])|per\s?cent(?![\p{L}]))/iu.test(after)) unit = '%'
    else {
      const suffix =
        /^[\s-]*(?:de\s+)?(lei|leu|RON|euros?|EUR|USD|dolari|dollars|€|\$)(?![\p{L}])/iu.exec(after)
      const prefix = /(€|\$|(?<![\p{L}])(?:RON|EUR|USD))\s*$/u.exec(clean.slice(0, match.index))
      const word = suffix?.[1] ?? prefix?.[1]
      if (word) unit = currencyWords[word.toLowerCase()]
    }
    tokens.push(`${Number(value.toPrecision(12))}${unit}`)
  }
  return tokens
}

const currenciesOf = (text: string) => [
  ...new Set(
    found(text.replace(factPattern, ' ').replace(linkPattern, ' '), currencyPattern).map(
      (w) => currencyWords[w.toLowerCase()],
    ),
  ),
]

function nests(text: string): boolean {
  const stack: string[] = []
  for (const tag of found(text, tagPattern)) {
    if (tag.endsWith('/>')) continue
    if (tag.startsWith('</')) {
      if (stack.pop() !== tag.slice(2, -1)) return false
    } else stack.push(tag.slice(1, -1))
  }
  return stack.length === 0
}

/** The names of the checks a translated piece fails. */
export function checkPiece(source: string, target: string, from: Locale, to: Locale): CheckName[] {
  if (!target?.trim()) return source.trim() ? ['empty'] : []
  const failed: CheckName[] = []
  if (!same(found(source, factPattern), found(target, factPattern))) failed.push('facts')
  if (!same(found(source, tagPattern), found(target, tagPattern)) || !nests(target))
    failed.push('tags')
  if (!same(found(source, linkPattern), found(target, linkPattern))) failed.push('links')
  if (!same(figuresOf(source, from), figuresOf(target, to))) failed.push('numbers')
  if (!same(currenciesOf(source), currenciesOf(target))) failed.push('currency')
  return failed
}

/** Romanian is written with comma below, whatever the service returns. */
export const romanianDiacritics = (text: string): string =>
  text
    .replaceAll('\u015f', 'ș')
    .replaceAll('\u0163', 'ț')
    .replaceAll('\u015e', 'Ș')
    .replaceAll('\u0162', 'Ț')
