import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/departments'

/** What one row of the activity log records. */
export const auditActions = [
  { value: 'login', label: { ro: 'Autentificare', en: 'Sign-in' } },
  { value: 'login-failed', label: { ro: 'Autentificare eșuată', en: 'Failed sign-in' } },
  { value: 'logout', label: { ro: 'Ieșire', en: 'Sign-out' } },
  { value: 'create', label: { ro: 'Adăugare', en: 'Created' } },
  { value: 'update', label: { ro: 'Modificare', en: 'Changed' } },
  { value: 'publish', label: { ro: 'Publicare', en: 'Published' } },
  { value: 'unpublish', label: { ro: 'Retragere de pe site', en: 'Unpublished' } },
  { value: 'delete', label: { ro: 'Ștergere', en: 'Deleted' } },
] as const

export type AuditAction = (typeof auditActions)[number]['value']

/**
 * The activity log: sign-ins and every change staff make in the panel, who and when. Rows are
 * written only by the hooks in `src/lib/audit/record.ts` and never edited or deleted. Only the
 * admin reads them, on the "Jurnal activitate" screen (`AuditView`).
 */
export const AuditLog: CollectionConfig = {
  slug: 'audit-log',
  labels: {
    singular: { ro: 'Înregistrare jurnal', en: 'Log entry' },
    plural: { ro: 'Jurnal activitate', en: 'Activity log' },
  },
  admin: {
    // The admin reads it on its own screen (/admin/jurnal), not as a list.
    hidden: true,
    useAsTitle: 'docTitle',
    defaultColumns: ['createdAt', 'userName', 'action', 'section', 'docTitle'],
  },
  access: {
    read: adminOnly,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    {
      name: 'action',
      type: 'select',
      required: true,
      index: true,
      options: auditActions.map((a) => ({ value: a.value, label: a.label })),
    },
    { name: 'user', type: 'relationship', relationTo: 'users', index: true },
    // Kept as text too: the row still says who it was after the account is deleted.
    { name: 'userName', type: 'text' },
    { name: 'roles', type: 'text' },
    { name: 'section', type: 'text', index: true },
    { name: 'docId', type: 'text' },
    { name: 'docTitle', type: 'text' },
    { name: 'locale', type: 'text' },
    // Saved as a draft rather than published.
    { name: 'draft', type: 'checkbox' },
    { name: 'changes', type: 'json' },
    { name: 'ip', type: 'text' },
    { name: 'agent', type: 'text' },
  ],
}
