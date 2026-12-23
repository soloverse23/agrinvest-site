/**
 * The collections whose published Romanian or English text is translated and published in the other
 * language. To enrol another one, add its slug here: it needs drafts and localized text fields.
 */
export const translatedCollections = ['finance-products', 'finance-questions'] as const

export type TranslatedSlug = (typeof translatedCollections)[number]

export const isTranslated = (slug: string): slug is TranslatedSlug =>
  (translatedCollections as readonly string[]).includes(slug)

export const jobsSlug = 'translation-jobs'

/** Marks the system's own publish, which never makes a job. */
export const translationContext = 'translation'

export const minTokenLength = 32

/** Without a token of at least 32 characters the feature is off: no hook work, no endpoint. */
export const translationEnabled = (): boolean =>
  (process.env.TRANSLATE_TOKEN?.length ?? 0) >= minTokenLength
