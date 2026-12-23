import { postgresAdapter } from '@payloadcms/db-postgres'
import { EXPERIMENTAL_TableFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import { en } from '@payloadcms/translations/languages/en'
import { ro } from '@payloadcms/translations/languages/ro'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { ActiveIngredients } from './collections/ActiveIngredients'
import { AuditLog } from './collections/AuditLog'
import { Bases } from './collections/Bases'
import { Brands } from './collections/Brands'
import { BuyPrices } from './collections/BuyPrices'
import { Categories } from './collections/Categories'
import { Counties } from './collections/Counties'
import { Crops } from './collections/Crops'
import { DieselPrices } from './collections/DieselPrices'
import { Documents } from './collections/Documents'
import { FinanceApplications } from './collections/FinanceApplications'
import { FinanceProducts } from './collections/FinanceProducts'
import { FinanceQuestions } from './collections/FinanceQuestions'
import { Guides } from './collections/Guides'
import { Leads } from './collections/Leads'
import { MarketPrices } from './collections/MarketPrices'
import { Media } from './collections/Media'
import { NewsBlocked } from './collections/NewsBlocked'
import { NewsEditions } from './collections/NewsEditions'
import { NewsItems } from './collections/NewsItems'
import { NewsRuns } from './collections/NewsRuns'
import { NewsStories } from './collections/NewsStories'
import { SocialPosts } from './collections/SocialPosts'
import { Newsletters } from './collections/Newsletters'
import { Outbox } from './collections/Outbox'
import { Pages } from './collections/Pages'
import { People } from './collections/People'
import { Carts } from './collections/Carts'
import { Orders } from './collections/Orders'
import { PriceHistory } from './collections/PriceHistory'
import { Products } from './collections/Products'
import { Subscriptions } from './collections/Subscriptions'
import { Targets } from './collections/Targets'
import { TranslationJobs } from './collections/TranslationJobs'
import { Users } from './collections/Users'
import { hiddenUnlessAdmin } from './access/departments'
import { panelFindEndpoint } from './lib/panel/find'
import { panelHereEndpoint } from './lib/panel/here'
import { Figures } from './globals/Figures'
import { NewsSettings } from './globals/NewsSettings'
import { Footer } from './globals/Footer'
import { LeadRouting } from './globals/LeadRouting'
import { Navigation } from './globals/Navigation'
import { SeoDefaults } from './globals/SeoDefaults'
import { ShopHome } from './globals/ShopHome'
import { toolsGroup } from './fields/tools'
import { defaultLocale } from './i18n/config'
import { jobTasks } from './lib/jobs/tasks'
import { vercelBlob } from './lib/storage/blob'
import { withAudit, withAuditGlobal } from './lib/audit/record'
import { withTranslation } from './lib/translate'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/**
 * Media goes to Vercel Blob or Cloudflare R2, whichever is configured; local disk otherwise
 * (dev, CI). Vercel's own disk is read-only, so hosted uploads need one of the two.
 */
const r2 = process.env.R2_BUCKET
  ? s3Storage({
      bucket: process.env.R2_BUCKET,
      collections: { media: true, documents: true },
      config: {
        endpoint: process.env.R2_ENDPOINT,
        region: 'auto',
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
        },
      },
    })
  : null

export default buildConfig({
  admin: {
    user: Users.slug,
    // The staff panel is light only: people here edit text, a second theme is one more option.
    theme: 'light',
    meta: { titleSuffix: ' · Agrinvest panou' },
    components: {
      graphics: {
        Logo: '@/components/admin/panel/Brand#PanelLogo',
        Icon: '@/components/admin/panel/Brand#PanelIcon',
      },
      providers: ['@/components/admin/panel/PanelMode#PanelMode'],
      // Login: the brand panel on the left, a heading over the form and a help line under it.
      beforeLogin: [
        '@/components/admin/panel/LoginParts#LoginAside',
        '@/components/admin/panel/LoginParts#LoginIntro',
      ],
      afterLogin: ['@/components/admin/panel/LoginParts#LoginHelp'],
      // The sidebar in work categories per department; Payload's own list is hidden (custom.scss).
      beforeNavLinks: ['@/components/admin/panel/PanelNav#PanelNav'],
      views: {
        // The admin's activity log: sign-ins and who changed what (`AuditView`).
        journal: { Component: '@/components/admin/panel/AuditView#AuditView', path: '/jurnal' },
        // "Ciorne": the unpublished drafts the account may edit (`src/lib/panel/drafts.ts`).
        drafts: { Component: '@/components/admin/panel/DraftsView#DraftsView', path: '/ciorne' },
        // One screen per department: the page finder and its own sections (Phase 9).
        dashboard: { Component: '@/components/admin/panel/PanelDashboard#PanelDashboard' },
      },
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  endpoints: [panelFindEndpoint, panelHereEndpoint],
  collections: [
    Pages,
    Bases,
    Counties,
    Crops,
    Products,
    Categories,
    Brands,
    ActiveIngredients,
    Targets,
    PriceHistory,
    Carts,
    Orders,
    FinanceProducts,
    FinanceQuestions,
    Guides,
    FinanceApplications,
    BuyPrices,
    MarketPrices,
    DieselPrices,
    NewsItems,
    NewsStories,
    NewsEditions,
    NewsRuns,
    NewsBlocked,
    SocialPosts,
    Subscriptions,
    Outbox,
    Newsletters,
    People,
    Leads,
    Media,
    Documents,
    Users,
    AuditLog,
    // Every staff change is written to the activity log (`src/lib/audit/record.ts`).
  ]
    .map(withAudit)
    // Translation drafts for the finance texts; their job list is not staff activity.
    .map(withTranslation)
    .concat(TranslationJobs),
  // Background tasks, started by the cron route (`src/app/api/cron/[task]/route.ts`).
  jobs: {
    tasks: jobTasks,
    // Failed runs stay in `payload-jobs` with their error; successful ones are removed.
    deleteJobOnComplete: true,
    jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
      ...defaultJobsCollection,
      admin: { ...defaultJobsCollection.admin, hidden: hiddenUnlessAdmin, group: toolsGroup },
    }),
  },
  globals: [Figures, Navigation, Footer, SeoDefaults, LeadRouting, ShopHome, NewsSettings].map(
    withAuditGlobal,
  ),
  editor: lexicalEditor({
    features: ({ defaultFeatures }) => [...defaultFeatures, EXPERIMENTAL_TableFeature()],
  }),
  // Content locales (what visitors read). Romanian is the source language.
  localization: {
    locales: [
      { code: 'ro', label: 'Română' },
      { code: 'en', label: 'English' },
    ],
    defaultLocale,
    fallback: true,
  },
  // Admin interface languages (what staff see).
  i18n: {
    fallbackLanguage: 'ro',
    supportedLanguages: { ro, en },
    // Plainer Romanian for the buttons staff press every day.
    translations: {
      ro: {
        general: {
          dashboard: 'Acasă',
          locale: 'Limba',
          locales: 'Limbi',
          createNew: 'Adaugă',
        },
        version: {
          changed: 'Modificat, nepublicat',
          currentDraft: 'Ciorna actuală',
          draftHasPublishedVersion: 'Ciornă (are versiune publicată)',
          draftSavedSuccessfully: 'Ciorna a fost salvată.',
          previouslyDraft: 'Ciornă anterioară',
          restoreAsDraft: 'Readu ca ciornă',
          restoreThisVersion: 'Readu această versiune',
          revertToPublished: 'Renunță la modificări',
          draft: 'Ciornă',
          saveDraft: 'Salvează ciorna',
          publish: 'Publică',
          publishChanges: 'Publică pe site',
          unpublish: 'Retrage de pe site',
          unpublishing: 'Se retrage…',
          status: 'Stare',
          schedulePublish: 'Programează publicarea',
        },
      },
    },
  },
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    // Development pushes the schema; production applies these files (`npm run migrate`).
    migrationDir: path.resolve(dirname, 'migrations'),
  }),
  sharp,
  plugins: r2 ? [vercelBlob(), r2] : [vercelBlob()],
})
