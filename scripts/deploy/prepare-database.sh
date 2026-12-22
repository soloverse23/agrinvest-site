#!/bin/sh
# Runs before every Vercel build, which reads the database. Applies pending migrations, fills an
# empty database once, then applies the reviewed data (data/products, data/finance): those steps are
# idempotent and leaves alone anything staff changed in the admin. Uses Vercel's own
# environment, so no credentials leave it.
# Exports stay inside this script: the build itself keeps the pooled DATABASE_URL.
set -e

# Database guard, before any database command: a preview build must never touch production.
# PRODUCTION_DB_ID is the Neon endpoint id of production (ep-name-123456), not a secret.
# Never print a connection string or a host here.
stop() {
  echo "database check failed: $1" >&2
  exit 1
}
if [ "$VERCEL_ENV" = "preview" ]; then
  [ -n "$PRODUCTION_DB_ID" ] || stop "PRODUCTION_DB_ID is not set for preview builds"
  # A mistyped value would match nothing and let a preview through.
  case "$PRODUCTION_DB_ID" in
    *[!a-z0-9-]* | *-pooler) stop "PRODUCTION_DB_ID must be only the endpoint id, like ep-name-123456" ;;
    ep-?*) ;;
    *) stop "PRODUCTION_DB_ID must be only the endpoint id, like ep-name-123456" ;;
  esac
  [ -n "$DATABASE_URL_UNPOOLED" ] || stop "DATABASE_URL_UNPOOLED is not set"
  case "$DATABASE_URL" in
    *"$PRODUCTION_DB_ID"*) stop "DATABASE_URL of this preview points to the production database" ;;
  esac
  case "$DATABASE_URL_UNPOOLED" in
    *"$PRODUCTION_DB_ID"*) stop "DATABASE_URL_UNPOOLED of this preview points to the production database" ;;
  esac
  echo "database check: preview uses its own database"
elif [ "$VERCEL_ENV" = "production" ] && [ -n "$PRODUCTION_DB_ID" ]; then
  case "$DATABASE_URL" in
    *"$PRODUCTION_DB_ID"*) ;;
    *) stop "DATABASE_URL of production does not point to the production database" ;;
  esac
  case "$DATABASE_URL_UNPOOLED" in
    *"$PRODUCTION_DB_ID"*) ;;
    *) stop "DATABASE_URL_UNPOOLED of production does not point to the production database" ;;
  esac
  echo "database check: production uses the production database"
fi

export NODE_ENV=production
export DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
# Photos need cloud storage: Vercel's own disk is read-only.
if [ -n "$BLOB_STORE_ID" ] || [ -n "$R2_BUCKET" ]; then export SEED_PHOTOS=true; fi
npm run migrate
SEED_ONLY_IF_EMPTY=true npm run seed
npm run apply:products
npm run apply:finance
# New question texts as unpublished drafts for staff, each offered once. Nothing is published,
# and a failure must not stop the deploy.
npm run propose:finance-questions || echo "question drafts failed; see the log above"
npm run apply:tools
npm run apply:articles
# Phase 7b menu, footer and home on a live site; after the entry points, which then skip.
npm run apply:redesign
# Phase 7c shop: category icons and the shop page defaults, only where they are still empty.
npm run apply:shop
# Phase 7f: market history (Brent, ECB rates, World Bank, fuel) once; the cron jobs keep it.
npm run apply:markets
# Phase 9: the department accounts of the staff panel, only those not there yet.
npm run apply:panel
# One-time demo data on the test domain (owner's request, 2026-11-10). Runs only in the
# production build and only while DEMO_PASSWORD is set in Vercel; skips itself once applied.
# A failure must not stop the deploy. Remove DEMO_PASSWORD afterwards to switch it off.
if [ "$VERCEL_ENV" = "production" ] && [ -n "$DEMO_PASSWORD" ]; then
  DEMO_ALLOW_REMOTE=agrinvest-test-domain npm run seed:demo || echo "demo seed failed; see the log above"
fi
# A warning only: a changed ANAF address must not stop a deploy, the buyer can type the data.
npm run check:anaf || true
