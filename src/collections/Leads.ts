import {
  ValidationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
} from 'payload'

import { isAdminField } from '@/access'
import { adminForm } from '@/fields/staff'
import { locales } from '@/i18n/config'
import { routedPerson } from '@/lib/leads/routing'
import { leadTypeOptions } from '@/lib/leads/types'
import { adminOnly, editors, hiddenUnlessOwner, ownRowsOnly } from '@/access/departments'

/** Assigns a new lead to the person set for its type in the Lead routing global. */
const assign: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation !== 'create' || data.assignedTo) return data
  data.assignedTo = await routedPerson(req, data.type)
  return data
}

/**
 * Contact rules per type (decision 0010). A quick request needs one contact, a phone or an
 * email, and no name. Every other type needs a name, a phone and an email.
 */
export function leadContactErrors(data: {
  type?: string | null
  name?: string | null
  phone?: string | null
  email?: string | null
}): { path: string; message: string }[] {
  const has = (v?: string | null) => Boolean(v?.trim())
  if (data.type === 'quick')
    return has(data.phone) || has(data.email)
      ? []
      : [{ path: 'phone', message: 'A quick request needs a phone or an email.' }]
  return (['name', 'phone', 'email'] as const)
    .filter((f) => !has(data[f]))
    .map((path) => ({ path, message: `This lead type needs a ${path}.` }))
}

/** Runs on every save, so staff edits follow the same rules as the site's forms. */
const contactRules: CollectionBeforeValidateHook = ({ data, originalDoc }) => {
  const errors = leadContactErrors({ ...originalDoc, ...data })
  if (errors.length) throw new ValidationError({ collection: 'leads', errors })
  return data
}

/**
 * Enquiries from the site's forms. Created only by the `submitLead` server action
 * (Local API); visitors can neither read nor create through the REST or GraphQL API.
 */
export const Leads: CollectionConfig = {
  slug: 'leads',
  labels: { singular: { ro: 'Cerere', en: 'Lead' }, plural: { ro: 'Cereri', en: 'Leads' } },
  admin: {
    hidden: hiddenUnlessOwner('leads'),
    // Each department reads only the request types it handles (`rowRules` in departments.ts).
    baseListFilter: ownRowsOnly('leads'),
    useAsTitle: 'name',
    defaultColumns: ['name', 'type', 'phone', 'email', 'assignedTo', 'status', 'createdAt'],
  },
  access: {
    read: editors('leads'),
    create: () => false,
    update: editors('leads'),
    delete: adminOnly,
  },
  hooks: { beforeValidate: [contactRules], beforeChange: [assign] },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'type',
          type: 'select',
          required: true,
          label: { ro: 'Tip', en: 'Type' },
          options: leadTypeOptions,
          // The type decides the department that handles the request, so only the admin changes it.
          access: { update: isAdminField },
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          defaultValue: 'new',
          label: { ro: 'Stare', en: 'Status' },
          options: [
            { value: 'new', label: { ro: 'Nouă', en: 'New' } },
            { value: 'contacted', label: { ro: 'Contactat', en: 'Contacted' } },
            { value: 'closed', label: { ro: 'Închisă', en: 'Closed' } },
          ],
        },
        {
          name: 'assignedTo',
          type: 'relationship',
          relationTo: 'people',
          label: { ro: 'Responsabil', en: 'Assigned to' },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        // Required per type by `contactRules`: a quick request may have only one contact.
        { name: 'name', type: 'text', label: { ro: 'Nume', en: 'Name' } },
        { name: 'phone', type: 'text', label: { ro: 'Telefon', en: 'Phone' } },
        { name: 'email', type: 'email', label: { ro: 'Email', en: 'Email' } },
      ],
    },
    {
      type: 'row',
      fields: [
        { name: 'company', type: 'text', label: { ro: 'Firmă', en: 'Company' } },
        { name: 'cui', type: 'text', label: 'CUI' },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'county',
          type: 'relationship',
          relationTo: 'counties',
          label: { ro: 'Județ', en: 'County' },
        },
        // A finance request has no base or crop, unless someone filled one in.
        adminForm(
          {
            name: 'base',
            type: 'relationship',
            relationTo: 'bases',
            label: { ro: 'Bază', en: 'Base' },
          },
          (data) => data?.type === 'finantare' && !data.base,
        ),
        adminForm(
          {
            name: 'crop',
            type: 'relationship',
            relationTo: 'crops',
            label: { ro: 'Cultură', en: 'Crop' },
            filterOptions: { isGrain: { equals: true } },
          },
          (data) => data?.type === 'finantare' && !data.crop,
        ),
      ],
    },
    {
      name: 'product',
      type: 'relationship',
      relationTo: 'products',
      hasMany: true,
      label: { ro: 'Produse', en: 'Products' },
      admin: {
        description: {
          ro: 'Produsul sau coșul din care a venit cererea de ofertă.',
          en: 'The product or cart a quote request came from.',
        },
        // Only shop requests come from a product: grain, diesel or transport requests never do.
        condition: (data) =>
          Boolean(data?.product?.length) || ['inputuri', 'quick', 'general'].includes(data?.type),
      },
    },
    {
      type: 'row',
      admin: { condition: (data) => data?.type === 'motorina' || data?.type === 'quick' },
      fields: [
        {
          name: 'quantity',
          type: 'number',
          min: 0,
          label: { ro: 'Cantitate', en: 'Quantity' },
          admin: {
            description: {
              ro: 'Motorină: litri. Cerere rapidă: ambalaje.',
              en: 'Diesel: litres. Quick request: packs.',
            },
          },
        },
        {
          name: 'deliveryDate',
          type: 'date',
          label: { ro: 'Data livrării', en: 'Delivery date' },
          admin: {
            condition: (data) => data?.type === 'motorina',
            date: { pickerAppearance: 'dayOnly' },
          },
        },
      ],
    },
    {
      type: 'row',
      admin: { condition: (data) => data?.type === 'quick' },
      fields: [
        {
          name: 'variant',
          type: 'text',
          label: { ro: 'Ambalaj (SKU)', en: 'Pack (SKU)' },
        },
        {
          name: 'hectares',
          type: 'number',
          min: 0,
          label: { ro: 'Suprafață (ha)', en: 'Area (ha)' },
          admin: {
            description: {
              ro: 'Din calculatorul de doze, dacă vizitatorul l-a folosit.',
              en: 'From the dose calculator, when the visitor used it.',
            },
          },
        },
      ],
    },
    { name: 'message', type: 'textarea', label: { ro: 'Mesaj', en: 'Message' } },
    {
      name: 'meta',
      type: 'group',
      label: { ro: 'De unde a venit cererea', en: 'Where the request came from' },
      admin: { readOnly: true },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'locale',
              type: 'select',
              options: [...locales],
              label: { ro: 'Limba', en: 'Language' },
            },
            { name: 'sourcePath', type: 'text', label: { ro: 'Pagina', en: 'Page' } },
            adminForm({
              name: 'consentVersion',
              type: 'text',
              label: { ro: 'Versiunea acordului', en: 'Consent version' },
            }),
          ],
        },
        adminForm({
          type: 'row',
          fields: [
            { name: 'utmSource', type: 'text' },
            { name: 'utmMedium', type: 'text' },
            { name: 'utmCampaign', type: 'text' },
          ],
        }),
      ],
    },
    {
      name: 'notes',
      type: 'textarea',
      label: { ro: 'Notițe interne', en: 'Internal notes' },
      admin: { description: { ro: 'Doar pentru colegi.', en: 'For colleagues only.' } },
    },
  ],
}
