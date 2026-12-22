import type { CollectionConfig } from 'payload'

import { isAdminField, publishedOrStaff } from '@/access'
import { faq, seo, slug } from '@/fields'
import { enrichmentLedger, hubFields } from '@/fields/shop'
import { adminForm } from '@/fields/staff'
import { localeOf } from '@/i18n/config'
import { cropPath } from '@/i18n/routes'
import { revalidate, tags } from '@/lib/revalidate'
import { pingIndexNow } from '@/lib/seo/indexnow'
import { adminOnly, adminRequest, creators, editors, hiddenUnlessOwner } from '@/access/departments'

/**
 * Crops. `isGrain` marks the ones Agrinvest buys: only those get grain pages, sitemap entries
 * and lead options. All crops serve the shop (dose tables, crop hubs), prices and guides.
 * Lists and pickers follow the harvest order (orz, grâu, rapiță, floarea-soarelui, porumb), the
 * order the site uses everywhere; crops without a place come after them.
 */
export const Crops: CollectionConfig = {
  slug: 'crops',
  labels: { singular: { ro: 'Cultură', en: 'Crop' }, plural: { ro: 'Culturi', en: 'Crops' } },
  admin: {
    hidden: hiddenUnlessOwner('crops'),
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'key', '_status'],
    // Cereale works only on the five crops Agrinvest buys; the shop's other crops are the admin's.
    baseListFilter: ({ req }) => (adminRequest(req) ? null : { isGrain: { equals: true } }),
  },
  defaultSort: 'harvestOrder',
  access: {
    read: publishedOrStaff,
    create: creators('crops'),
    update: editors('crops'),
    delete: adminOnly,
  },
  versions: { drafts: true, maxPerDoc: 20 },
  hooks: {
    afterChange: [
      ({ doc, req }) => {
        revalidate(tags.crops)
        // The slug is per language: ping the URL of the language that was saved.
        if (doc._status === 'published' && doc.isGrain)
          void pingIndexNow([cropPath(doc.slug, localeOf(req.locale))])
      },
    ],
    afterDelete: [() => revalidate(tags.crops)],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      localized: true,
      required: true,
      label: { ro: 'Nume', en: 'Name' },
    },
    adminForm({
      name: 'key',
      type: 'text',
      required: true,
      unique: true,
      label: { ro: 'Cheie tehnică', en: 'Technical key' },
      // Icons, prices and colours hang on it: only the admin changes it.
      access: { update: isAdminField },
      validate: (value: null | string | undefined) =>
        /^[a-z][a-z-]*$/.test(value ?? '') || 'Lowercase English letters and hyphens only.',
      admin: {
        description: {
          ro: 'Cheie stabilă, în engleză, pentru pictograme, prețuri și culori.',
          en: 'Stable English key for icons, prices and data colours.',
        },
      },
    }),
    {
      name: 'isGrain',
      type: 'checkbox',
      defaultValue: false,
      label: { ro: 'Agrinvest cumpără această cultură', en: 'Agrinvest buys this crop' },
      access: { update: isAdminField },
      admin: {
        position: 'sidebar',
        description: {
          ro: 'Pornește pagina de cereale, intrarea în sitemap și opțiunea din formulare.',
          en: 'Turns on the grain page, the sitemap entry and the lead form option.',
        },
      },
    },
    {
      name: 'harvestOrder',
      type: 'number',
      index: true,
      label: { ro: 'Ordinea la recoltare', en: 'Harvest order' },
      admin: {
        position: 'sidebar',
        description: {
          ro: 'Ordinea în liste: 1 orz, 2 grâu, 3 rapiță, 4 floarea-soarelui, 5 porumb.',
          en: 'Order in lists and pickers: 1 barley, 2 wheat, 3 rapeseed, 4 sunflower, 5 maize.',
        },
      },
    },
    {
      name: 'intro',
      type: 'textarea',
      localized: true,
      label: { ro: 'Prezentare scurtă', en: 'Short intro' },
    },
    {
      name: 'quality',
      type: 'group',
      label: { ro: 'Parametri de calitate', en: 'Quality parameters' },
      admin: {
        description: {
          ro: 'Parametrii de calitate Agrinvest la achiziție. Umiditatea și corpurile străine de bază sunt și valorile din calculatorul de preț net.',
          en: 'Agrinvest’s quality parameters for buying. Base moisture and foreign matter are also the net price calculator’s values.',
        },
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'moisture',
              type: 'number',
              label: { ro: 'Umiditate de bază (%)', en: 'Base moisture (%)' },
            },
            {
              name: 'impurities',
              type: 'number',
              label: { ro: 'Corpuri străine de bază (%)', en: 'Base foreign matter (%)' },
            },
            {
              name: 'hectolitre',
              type: 'number',
              label: {
                ro: 'Masă hectolitrică minimă (kg/hl)',
                en: 'Minimum hectolitre mass (kg/hl)',
              },
            },
          ],
        },
        {
          name: 'parameters',
          type: 'array',
          label: { ro: 'Alți parametri', en: 'Other parameters' },
          labels: {
            singular: { ro: 'Parametru', en: 'Parameter' },
            plural: { ro: 'Parametri', en: 'Parameters' },
          },
          admin: {
            components: { RowLabel: '@/components/admin/QualityRowLabel#QualityRowLabel' },
            initCollapsed: true,
            description: {
              ro: 'Câte un rând: masa hectolitrică de bază, proteina, uleiul, boabele sparte, aflatoxinele…',
              en: 'One row each: base hectolitre mass, protein, oil, broken grains, aflatoxins…',
            },
          },
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'name',
                  type: 'text',
                  required: true,
                  localized: true,
                  label: { ro: 'Parametru', en: 'Parameter' },
                },
                {
                  name: 'base',
                  type: 'text',
                  localized: true,
                  label: { ro: 'Bază', en: 'Base' },
                  admin: { placeholder: '62 kg/hl' },
                },
                {
                  name: 'limit',
                  type: 'text',
                  localized: true,
                  label: { ro: 'Limită', en: 'Limit' },
                  admin: { placeholder: 'min. 60 kg/hl' },
                },
              ],
            },
          ],
        },
        {
          name: 'notes',
          type: 'textarea',
          localized: true,
          label: { ro: 'Notă', en: 'Note' },
        },
      ],
    },
    {
      name: 'gddBase',
      type: 'number',
      label: { ro: 'Prag GDD (°C)', en: 'GDD base (°C)' },
      admin: {
        description: {
          ro: 'Temperatura de bază pentru gradele-zile din paginile meteo. Gol: fără GDD pentru această cultură.',
          en: 'Base temperature for growing degree days on the weather pages. Leave empty to hide GDD for this crop.',
        },
      },
    },
    faq,
    adminForm(seo),
    {
      name: 'shop',
      type: 'group',
      label: { ro: 'Pagina din magazin', en: 'Shop hub' },
      admin: { description: 'The crop hub in the shop (/magazin/cultura/…).' },
      fields: hubFields,
    },
    slug('name', true),
    enrichmentLedger,
  ],
}
