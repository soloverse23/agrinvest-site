import type { Condition, Field, RowField } from 'payload'

import { staffRequest } from '@/access'
import { adminRequest } from '@/access/departments'

/**
 * What the edit forms show to department accounts (Phase 9.6). This only changes the form: it
 * is not access control, a hidden value stays in the document and is saved back unchanged.
 */

/** A signed-in staff account without the admin role. No account (deploy, seed, tests): false. */
export const departmentAccount = (user: unknown): boolean => {
  const req = { user: user as never }
  return staffRequest(req) && !adminRequest(req)
}

type Data = Record<string, unknown> | undefined

/**
 * `admin.condition` that hides from department accounts, always or only for the documents
 * `when` picks. Use it only on a row, a `tabs` field or an unnamed tab: on a field that holds a
 * value, Payload also drops the column's NOT NULL and makes the generated type optional.
 */
export const hiddenFromStaff =
  (when?: (data: Data) => boolean): Condition =>
  (data, _siblingData, { user }) =>
    !departmentAccount(user) || Boolean(when && !when(data))

/** One field shown to the admin only, wrapped in a row so the schema and types stay the same. */
export const adminForm = (field: Field, when?: (data: Data) => boolean): RowField => ({
  type: 'row',
  admin: {
    condition: hiddenFromStaff(when),
    position: (field.admin as { position?: 'sidebar' } | undefined)?.position,
  },
  fields: [field],
})
