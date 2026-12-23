import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionAfterErrorHook,
  CollectionAfterLoginHook,
  CollectionAfterLogoutHook,
  CollectionConfig,
  GlobalAfterChangeHook,
  GlobalConfig,
  Payload,
  PayloadRequest,
} from 'payload'

import { staffRequest } from '@/access'
import type { AuditAction } from '@/collections/AuditLog'

import { diff, type Change } from './diff'

/**
 * The activity log's writers (see `src/collections/AuditLog.ts`). Only work done by a staff
 * account is logged: visitors' forms, the hourly news job and the deploy scripts run without a
 * `users` account and stay out. The one exception is the automatic translation, which writes its
 * own row (`src/lib/translate/jobs.ts`). A failed log write never fails the save it describes.
 */

type Entry = {
  action: AuditAction
  section?: string
  docId?: string
  docTitle?: string
  locale?: string
  draft?: boolean
  changes?: Change[]
  ip?: string
  agent?: string
  user?: number | null
  userName?: string
  roles?: string
}

/** Set `context: { skipAudit: true }` on a save that should not appear in the log. */
const skipped = (req: PayloadRequest, context?: Record<string, unknown>) =>
  Boolean(context?.skipAudit || req.context?.skipAudit)

type Who = {
  id?: number
  name?: string | null
  username?: string | null
  email?: string | null
  roles?: string[] | null
}

const who = (user: unknown): Pick<Entry, 'user' | 'userName' | 'roles'> => {
  const u = (user ?? {}) as Who
  return {
    user: typeof u.id === 'number' ? u.id : null,
    userName: u.name || u.username || u.email || undefined,
    roles: Array.isArray(u.roles) ? u.roles.join(', ') : undefined,
  }
}

const header = (req: PayloadRequest, name: string) => req.headers?.get?.(name) ?? undefined

const clientOf = (req: PayloadRequest) => ({
  ip: (header(req, 'x-forwarded-for')?.split(',')[0] ?? header(req, 'x-real-ip'))?.trim(),
  agent: header(req, 'user-agent')?.slice(0, 300),
})

export async function write(payload: Payload, data: Entry, req?: PayloadRequest) {
  try {
    await payload.create({
      collection: 'audit-log',
      data: data as never,
      // Inside the save's own transaction: a save that rolls back leaves no log row.
      ...(req ? { req } : {}),
      overrideAccess: true,
      context: { skipAudit: true },
    })
  } catch (err) {
    payload.logger.error({ err, msg: `audit log: could not record ${data.action}` })
  }
}

export const titleOf = (
  config: { admin?: { useAsTitle?: string } },
  doc: Record<string, unknown>,
) => {
  const field = config.admin?.useAsTitle
  const value = field ? doc[field] : undefined
  if (typeof value === 'string' && value) return value.slice(0, 200)
  if (value && typeof value === 'object') {
    const map = value as Record<string, unknown>
    const text = map.ro ?? map.en
    if (typeof text === 'string') return text.slice(0, 200)
  }
  if (typeof doc.filename === 'string') return doc.filename
  return undefined
}

/** Create, change, publish or unpublish, from the publish state before and after. */
export function actionOf(
  operation: 'create' | 'update',
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
  draftSave: boolean,
): AuditAction {
  if (operation === 'create') return 'create'
  const was = before?._status
  const is = after._status
  if (is === 'published' && was !== 'published') return 'publish'
  if (is === 'draft' && was === 'published' && !draftSave) return 'unpublish'
  return 'update'
}

const auditChange: CollectionAfterChangeHook = async ({
  collection,
  context,
  data,
  doc,
  operation,
  previousDoc,
  req,
}) => {
  if (!staffRequest(req) || skipped(req, context)) return doc
  const draftSave = String(req.query?.draft) === 'true'
  const changes = operation === 'update' ? diff(previousDoc, doc) : []
  if (data && typeof data === 'object' && 'password' in data && data.password)
    changes.unshift({ field: 'password', before: null, after: '••••••' })
  const action = actionOf(operation, previousDoc, doc, draftSave)
  // Saving the same form again with nothing changed is not activity.
  if (action === 'update' && changes.length === 0) return doc
  await write(
    req.payload,
    {
      action,
      section: collection.slug,
      docId: String(doc.id),
      docTitle: titleOf(collection, doc),
      locale: req.locale && req.locale !== 'all' ? req.locale : undefined,
      draft: doc._status === 'draft' || undefined,
      changes: changes.length ? changes : undefined,
      ...who(req.user),
    },
    req,
  )
  return doc
}

const auditDelete: CollectionAfterDeleteHook = async ({ collection, context, doc, id, req }) => {
  if (!staffRequest(req) || skipped(req, context)) return doc
  await write(
    req.payload,
    {
      action: 'delete',
      section: collection.slug,
      docId: String(id),
      docTitle: titleOf(collection, doc ?? {}),
      ...who(req.user),
    },
    req,
  )
  return doc
}

const auditGlobal: GlobalAfterChangeHook = async ({ context, doc, global, previousDoc, req }) => {
  if (!staffRequest(req) || skipped(req, context)) return doc
  const changes = diff(previousDoc, doc)
  if (changes.length === 0) return doc
  await write(
    req.payload,
    {
      action: 'update',
      section: global.slug,
      locale: req.locale && req.locale !== 'all' ? req.locale : undefined,
      changes,
      ...who(req.user),
    },
    req,
  )
  return doc
}

export const auditLogin: CollectionAfterLoginHook = async ({ req, user }) => {
  await write(req.payload, { action: 'login', ...who(user), ...clientOf(req) }, req)
  return user
}

export const auditLogout: CollectionAfterLogoutHook = async ({ req }) => {
  if (staffRequest(req))
    await write(req.payload, { action: 'logout', ...who(req.user), ...clientOf(req) })
}

/**
 * A wrong password or a locked account on the sign-in form. The name typed is kept (never the
 * password), so the admin can see someone guessing.
 */
export const auditFailedLogin: CollectionAfterErrorHook = async ({ error, req }) => {
  const failed = error?.name === 'AuthenticationError' || error?.name === 'LockedAuth'
  if (!failed || !req?.url?.includes('/login')) return
  const body = (req.data ?? {}) as { username?: unknown; email?: unknown }
  const typed = [body.username, body.email].find((v) => typeof v === 'string' && v)
  // Outside the request's transaction: the failed sign-in has nothing to commit.
  await write(req.payload, {
    action: 'login-failed',
    userName: typeof typed === 'string' ? typed.slice(0, 120) : undefined,
    docTitle: error.name === 'LockedAuth' ? 'locked' : undefined,
    ...clientOf(req),
  })
}

/** Never logged: the log itself. */
const notAudited = new Set(['audit-log'])

/** Adds the log hooks to a collection. */
export const withAudit = (config: CollectionConfig): CollectionConfig =>
  notAudited.has(config.slug)
    ? config
    : {
        ...config,
        hooks: {
          ...config.hooks,
          afterChange: [...(config.hooks?.afterChange ?? []), auditChange],
          afterDelete: [...(config.hooks?.afterDelete ?? []), auditDelete],
        },
      }

/** Adds the log hook to a global (site settings such as the menu or the figures). */
export const withAuditGlobal = (config: GlobalConfig): GlobalConfig => ({
  ...config,
  hooks: { ...config.hooks, afterChange: [...(config.hooks?.afterChange ?? []), auditGlobal] },
})
