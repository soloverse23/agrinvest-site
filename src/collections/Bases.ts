import type { CollectionConfig } from 'payload'

import { publishedOrStaff } from '@/access'
import { coordinates, factStatus, faq, seo, slug } from '@/fields'
import { locales } from '@/i18n/config'
import { baseUrl } from '@/i18n/routes'
import { revalidate, tags } from '@/lib/revalidate'
import { pingIndexNow } from '@/lib/seo/indexnow'
import { adminOnly, creators, editors, hiddenUnlessOwner } from '@/access/departments'

/**
 * Silo bases and collection points, shown on the storage page's map (`#baza-{slug}`; the slug is shared). Most details are not published yet
 * (figures register S4), so each group carries its own verification status and the page
 * shows only what exists.
 */
export const Bases: CollectionConfig = {
  slug: 'bases',
  labels: { singular: { ro: 'Bază', en: 'Base' }, plural: { ro: 'Baze', en: 'Bases' } },
  admin: {
    hidden: hiddenUnlessOwner('bases'),
    useAsTitle: 'name',
    defaultColumns: ['name', 'county', 'capacity', 'dryingCapacity', 'rail', '_status'],
  },
  defaultSort: 'name',
  access: {
    read: publishedOrStaff,
    create: creators('bases'),
    update: editors('bases'),
    delete: adminOnly,
  },
  versions: { drafts: true, maxPerDoc: 20 },
  hooks: {
    afterChange: [
      ({ doc, req }) => {
        revalidate(tags.bases)
        // The storage page shows the bases on its map.
        if (doc._status === 'published' && (!req.locale || req.locale === 'ro')) {
          void pingIndexNow(locales.map((l) => baseUrl(doc.slug, l).split('#')[0]!))
        }
      },
    ],
    afterDelete: [() => revalidate(tags.bases)],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      label: { ro: 'Nume', en: 'Name' },
      admin: { description: { ro: 'Cu diacritice: Crețești.', en: 'With diacritics: Crețești.' } },
    },
    {
      name: 'intro',
      type: 'textarea',
      localized: true,
      label: { ro: 'Prezentare scurtă', en: 'Short intro' },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: { ro: 'Capacitate și servicii', en: 'Capacity and services' },
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'capacity',
                  type: 'number',
                  min: 0,
                  label: { ro: 'Capacitate de depozitare (t)', en: 'Storage capacity (t)' },
                  admin: { description: { ro: 'Tone.', en: 'Tonnes.' } },
                },
                factStatus('capacityStatus', { label: { ro: 'Verificare', en: 'Check' } }),
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'dryingCapacity',
                  type: 'number',
                  min: 0,
                  label: { ro: 'Uscare/condiționare (t/24 h)', en: 'Drying/conditioning (t/24 h)' },
                  admin: {
                    description: {
                      ro: 'Tone pe 24 de ore. Gol: fără uscător sau încă necunoscut.',
                      en: 'Tonnes per 24 hours. Empty: no dryer or not known yet.',
                    },
                  },
                },
                {
                  name: 'rail',
                  type: 'checkbox',
                  defaultValue: false,
                  label: {
                    ro: 'Linie CF (încărcare în vagoane)',
                    en: 'Rail siding (wagon loading)',
                  },
                  admin: { style: { alignSelf: 'center' } },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'services',
                  type: 'select',
                  hasMany: true,
                  label: { ro: 'Servicii', en: 'Services' },
                  options: [
                    { value: 'reception', label: { ro: 'Recepție', en: 'Reception' } },
                    { value: 'drying', label: { ro: 'Uscare', en: 'Drying' } },
                    { value: 'cleaning', label: { ro: 'Precurățare', en: 'Cleaning' } },
                    { value: 'weighing', label: { ro: 'Cântărire', en: 'Weighing' } },
                    { value: 'storage', label: { ro: 'Depozitare', en: 'Storage' } },
                  ],
                },
                factStatus('servicesStatus', { label: { ro: 'Verificare', en: 'Check' } }),
              ],
            },
          ],
        },
        {
          label: { ro: 'Locație și contact', en: 'Location and contact' },
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'county',
                  type: 'relationship',
                  relationTo: 'counties',
                  label: { ro: 'Județ', en: 'County' },
                },
                factStatus('locationStatus', { label: { ro: 'Verificare', en: 'Check' } }),
              ],
            },
            {
              name: 'address',
              type: 'group',
              label: { ro: 'Adresă', en: 'Address' },
              fields: [
                {
                  type: 'row',
                  fields: [
                    { name: 'street', type: 'text', label: { ro: 'Stradă', en: 'Street' } },
                    { name: 'locality', type: 'text', label: { ro: 'Localitate', en: 'Locality' } },
                    {
                      name: 'postalCode',
                      type: 'text',
                      label: { ro: 'Cod poștal', en: 'Postal code' },
                    },
                  ],
                },
              ],
            },
            {
              ...coordinates('geo'),
              label: { ro: 'Coordonate', en: 'Coordinates' },
              admin: {
                description: { ro: 'Punctul bazei pe hartă.', en: 'The base’s dot on the map.' },
              },
            },
            {
              type: 'row',
              fields: [
                { name: 'phone', type: 'text', label: { ro: 'Telefon', en: 'Phone' } },
                {
                  name: 'contact',
                  type: 'relationship',
                  relationTo: 'people',
                  label: { ro: 'Persoană de contact', en: 'Contact person' },
                },
                factStatus('contactStatus', { label: { ro: 'Verificare', en: 'Check' } }),
              ],
            },
            {
              name: 'hours',
              type: 'array',
              label: { ro: 'Program', en: 'Opening hours' },
              labels: {
                singular: { ro: 'Interval', en: 'Slot' },
                plural: { ro: 'Intervale', en: 'Slots' },
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'days',
                      type: 'select',
                      hasMany: true,
                      required: true,
                      label: { ro: 'Zile', en: 'Days' },
                      options: [
                        { value: 'Mo', label: { ro: 'Luni', en: 'Monday' } },
                        { value: 'Tu', label: { ro: 'Marți', en: 'Tuesday' } },
                        { value: 'We', label: { ro: 'Miercuri', en: 'Wednesday' } },
                        { value: 'Th', label: { ro: 'Joi', en: 'Thursday' } },
                        { value: 'Fr', label: { ro: 'Vineri', en: 'Friday' } },
                        { value: 'Sa', label: { ro: 'Sâmbătă', en: 'Saturday' } },
                        { value: 'Su', label: { ro: 'Duminică', en: 'Sunday' } },
                      ],
                    },
                    {
                      name: 'opens',
                      type: 'text',
                      required: true,
                      label: { ro: 'Deschis de la', en: 'Opens' },
                      admin: { placeholder: '08:00' },
                    },
                    {
                      name: 'closes',
                      type: 'text',
                      required: true,
                      label: { ro: 'Până la', en: 'Closes' },
                      admin: { placeholder: '17:00' },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: { ro: 'Fotografii', en: 'Photos' },
          fields: [
            {
              name: 'photos',
              type: 'upload',
              relationTo: 'media',
              hasMany: true,
              label: { ro: 'Fotografii', en: 'Photos' },
            },
          ],
        },
        { label: { ro: 'Întrebări', en: 'FAQ' }, fields: [faq] },
        { label: 'SEO', fields: [seo] },
      ],
    },
    slug('name'),
  ],
}
