/**
 * `npm run propose:finance-questions`: saves the proposed question texts as unpublished drafts
 * in the database in `DATABASE_URL`. Runs on every deploy after `apply:finance`; not part of
 * `npm run seed`.
 */
import config from '@payload-config'
import { getPayload } from 'payload'

import { proposeQuestions } from './propose'

const payload = await getPayload({ config })
await proposeQuestions(payload)
process.exit(0)
