/**
 * Offers the new question texts in `data/finance/proposed-questions` to staff as unpublished
 * drafts. Deploys do not publish content: staff read the draft in the panel, preview it, and
 * publish, change or discard it. The public page stays as it is until then.
 *
 * A draft is saved only when the published text is still the baseline (`questions/{key}.json`),
 * no other draft is waiting and this text was never offered. The mark of an offer is kept in
 * Payload's key-value store, outside the question: publishing, editing, discarding and version
 * pruning do not touch it, so a draft is offered once. Changing a proposed file offers it again.
 */
import { resolve } from 'node:path'

import type { Payload } from 'payload'

import { hasPendingDraft } from '../pending-draft'
import { hashOf } from '../products/view'
import {
  financeDir,
  locales,
  questionDocView,
  questionTextData,
  questionTextView,
  readDir,
  type Loc,
} from './apply'
import { proposedQuestionFile, questionFile, type ProposedQuestionFile } from './schema'

export type ProposalResult =
  /** A draft was saved now. */
  | 'drafted'
  /** Offered by an earlier run: whatever staff did with it stands. */
  | 'offered'
  /** The public page already has this text. */
  | 'current'
  | 'waiting-draft'
  | 'edited'
  | 'unpublished'
  | 'failed'

/** Where the mark of an offer is kept: `{ ro?: hash, en?: hash }` of the offered file text. */
export const offerKey = (key: string) => `finance-question-draft:${key}`

type Doc = Record<string, unknown> & { id: number }
type Marks = Partial<Record<Loc, string>>

const noNames = {
  person: () => undefined,
  product: () => undefined,
  guide: () => undefined,
  question: () => undefined,
}
const textHash = (doc: Doc, l: Loc) => hashOf(questionDocView(doc, noNames)[`text.${l}`])

async function find(payload: Payload, key: string, draft: boolean) {
  const { docs } = await payload.find({
    collection: 'finance-questions',
    where: { key: { equals: key } },
    locale: 'all',
    depth: 0,
    limit: 1,
    draft,
  })
  return docs[0] as unknown as Doc | undefined
}

async function propose(
  payload: Payload,
  file: ProposedQuestionFile,
  baseline: Map<string, ReturnType<typeof questionFile.parse>>,
  log: (s: string) => void,
): Promise<ProposalResult> {
  const { key } = file
  const marks = ((await payload.kv.get(offerKey(key))) ?? {}) as Marks
  const open = locales.flatMap((l) => {
    const text = file.text[l]
    return text && marks[l] !== hashOf(text) ? [{ l, text }] : []
  })
  if (!open.length) return 'offered'

  const live = await find(payload, key, false)
  if (live?._status !== 'published') {
    log(`  ${key}: no draft, the question is not published`)
    return 'unpublished'
  }
  const carries = (doc: Doc) =>
    open.every(({ l, text }) => textHash(doc, l) === hashOf(questionTextView(text)))
  const remember = () =>
    payload.kv.set(offerKey(key), {
      ...marks,
      ...Object.fromEntries(open.map(({ l, text }) => [l, hashOf(text)])),
    })

  if (carries(live)) {
    await remember()
    return 'current'
  }
  if (await hasPendingDraft(payload, 'finance-questions', live.id)) {
    // Our own draft whose mark was not saved: record it now.
    if (carries((await find(payload, key, true))!)) {
      await remember()
      return 'offered'
    }
    log(`  ${key}: no draft, another unpublished draft is waiting in the admin`)
    return 'waiting-draft'
  }
  // Only the text to be replaced counts: a draft starts from the published question, so other
  // changes made by staff are in it too and publishing it keeps them.
  const old = baseline.get(key)
  if (!old || open.some(({ l }) => textHash(live, l) !== hashOf(questionTextView(old.text[l])))) {
    log(`  ${key}: no draft, the published text is not the one the new text replaces`)
    return 'edited'
  }
  for (const { l, text } of open) {
    await payload.update({
      collection: 'finance-questions',
      id: live.id,
      locale: l,
      // The address stays the published one.
      data: { ...questionTextData(text), slug: (live.slug as Marks)[l] } as never,
      draft: true,
      context: { skipChildren: true },
    })
  }
  await remember()
  return 'drafted'
}

export async function proposeQuestions(
  payload: Payload,
  log: (s: string) => void = console.log,
  dir = financeDir(),
): Promise<Record<string, ProposalResult>> {
  const files = readDir(resolve(dir, 'proposed-questions'), proposedQuestionFile)
  const baseline = new Map(readDir(resolve(dir, 'questions'), questionFile).map((f) => [f.key, f]))
  const results: Record<string, ProposalResult> = {}
  for (const file of files) {
    try {
      results[file.key] = await propose(payload, file, baseline, log)
    } catch (err) {
      log(`  ${file.key}: no draft, ${err instanceof Error ? err.message : 'unknown error'}`)
      results[file.key] = 'failed'
    }
  }
  const count = (r: ProposalResult) => Object.values(results).filter((v) => v === r).length
  log(
    `question drafts: ${files.length} proposed texts: ${count('drafted')} drafts saved, ` +
      `${count('offered')} offered before, ${count('current')} already published, ` +
      `${count('waiting-draft') + count('edited') + count('unpublished')} skipped, ` +
      `${count('failed')} failed`,
  )
  return results
}
