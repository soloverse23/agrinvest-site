import type { Payload, PayloadRequest } from 'payload'

import type { Locale } from '@/i18n/config'

type Text = Record<Locale, string>
type Parameter = { name: Text; base?: Text; limit?: Text }

export type GrainQuality = {
  /** Base moisture, %: also the net price calculator's base. */
  moisture: number
  /** Base foreign matter, %: also the calculator's base. */
  impurities: number
  /** Minimum hectolitre mass, kg/hl (the calculator's minimum), when the crop has one. */
  hectolitre: number | null
  parameters: Parameter[]
}

const same = (v: string): Text => ({ ro: v, en: v })
const bread = { ro: 'pentru panificație', en: 'for bread-making' }

/**
 * Agrinvest's quality parameters for buying grain, from the Head of Grain Trading's
 * "Parametrii de calitate a produselor" (grain buying induction, 12.02.2026), received
 * 2026-12-11. Applied by migration `20261211_121121_client_data` and by the seed.
 */
export const grainQuality: Record<string, GrainQuality> = {
  barley: {
    moisture: 14,
    impurities: 2,
    hectolitre: 60,
    parameters: [
      {
        name: { ro: 'Masă hectolitrică', en: 'Hectolitre mass' },
        base: same('62 kg/hl'),
        limit: same('min. 60 kg/hl'),
      },
    ],
  },
  wheat: {
    moisture: 14,
    impurities: 2,
    hectolitre: 76,
    parameters: [
      {
        name: { ro: 'Masă hectolitrică', en: 'Hectolitre mass' },
        base: same('77 kg/hl'),
        limit: { ro: `min. 76 kg/hl, ${bread.ro}`, en: `min. 76 kg/hl, ${bread.en}` },
      },
      {
        name: { ro: 'Proteină', en: 'Protein' },
        base: same('12 %'),
        limit: { ro: `min. 11,5 %, ${bread.ro}`, en: `min. 11.5 %, ${bread.en}` },
      },
      { name: { ro: 'Gluten', en: 'Gluten' }, base: same('24 %'), limit: bread },
    ],
  },
  rapeseed: {
    moisture: 9,
    impurities: 2,
    hectolitre: null,
    parameters: [{ name: { ro: 'Conținut de ulei', en: 'Oil content' }, base: same('40 %') }],
  },
  sunflower: {
    moisture: 9,
    impurities: 2,
    hectolitre: null,
    parameters: [{ name: { ro: 'Conținut de ulei', en: 'Oil content' }, base: same('44 %') }],
  },
  maize: {
    moisture: 14,
    impurities: 2,
    hectolitre: null,
    parameters: [
      {
        name: { ro: 'Boabe sparte', en: 'Broken grains' },
        limit: {
          ro: 'max. 5 % (trec prin sita cu orificii rotunde de 4,5 mm)',
          en: 'max. 5 % (through a 4.5 mm round-hole sieve)',
        },
      },
      { name: { ro: 'Aflatoxine', en: 'Aflatoxins' }, limit: same('max. 5 ppb') },
    ],
  },
}

/** The `quality` group of a crop in one locale, as Payload saves it. */
export const qualityData = (q: GrainQuality, locale: Locale, ids?: (string | null)[]) => ({
  moisture: q.moisture,
  impurities: q.impurities,
  hectolitre: q.hectolitre,
  notes: null,
  parameters: q.parameters.map((p, i) => ({
    ...(ids?.[i] ? { id: ids[i] } : {}),
    name: p.name[locale],
    base: p.base?.[locale] ?? null,
    limit: p.limit?.[locale] ?? null,
  })),
})

/**
 * Writes the parameters to the five grain crops, in both languages. The rows are saved in
 * Romanian first; the English text then goes into the same rows (same ids). Safe to repeat.
 */
export async function applyGrainQuality(payload: Payload, req?: PayloadRequest) {
  for (const [key, q] of Object.entries(grainQuality)) {
    const { docs } = await payload.find({
      collection: 'crops',
      where: { key: { equals: key } },
      limit: 1,
      depth: 0,
      req,
    })
    const crop = docs[0]
    if (!crop) continue
    const ro = await payload.update({
      collection: 'crops',
      id: crop.id,
      locale: 'ro',
      data: { quality: qualityData(q, 'ro'), _status: 'published' },
      context: { skipAudit: true },
      req,
    })
    const ids = (ro.quality?.parameters ?? []).map((p) => p.id ?? null)
    await payload.update({
      collection: 'crops',
      id: crop.id,
      locale: 'en',
      data: { quality: qualityData(q, 'en', ids), _status: 'published' },
      context: { skipAudit: true },
      req,
    })
  }
}
