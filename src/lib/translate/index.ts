/**
 * RO/EN translation: a publish queues the texts the other language is missing, a runner
 * fetches them from `/api/translate` and returns translations, which are published if they pass
 * the check. Applied around the collections, so their files are not edited.
 */
import type { CollectionConfig } from 'payload'

import { isTranslated } from './config'
import { withHooks } from './hooks'

export const withTranslation = (config: CollectionConfig): CollectionConfig => {
  if (!isTranslated(config.slug)) return config
  const hooked = withHooks(config)
  return {
    ...hooked,
    fields: [
      ...hooked.fields,
      {
        name: 'translationStatus',
        type: 'ui',
        admin: {
          position: 'sidebar',
          disableListColumn: true,
          components: {
            Field: '@/components/admin/translate/TranslationStatus#TranslationStatus',
          },
        },
      },
    ],
  }
}
