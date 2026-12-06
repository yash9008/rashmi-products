# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/rent-labour-pouch` → `main` on Web & Android)
- **Supabase Migration Live:** Verified `pouch_settlements` table, `day_reconciliations.pouch_saved`, and `ledger_settings.pouch_daily_target` / `pouch_start_date` live in Supabase.
- **Web App (`rashmi-products`):** Verified `tsc`, `eslint`, and `next build` pass; merged `feature/rent-labour-pouch` into `main` and pushed to GitHub/Vercel (`https://rashmi-products.vercel.app`).
- **Android App (`rashmi-products-android`):** Bumped to `versionCode = 2` (`v1.1`), rebuilt `app-debug.apk` (`21/21` unit tests passed), and merged `feature/rent-labour-pouch` into `main`.

## Current State & Important Notes
- **Web Production (`main`):** Deployed via GitHub/Vercel at `https://rashmi-products.vercel.app` with Shared Business PIN & Supabase sync.
- **Android APK (`main`):** Updated `v1.1` `app-debug.apk` built at `app/build/outputs/apk/debug/app-debug.apk` (Room v3 non-destructive `MIGRATION_2_3`).

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#1C1B18` / `#116B48` / `#B45309` / `#BE3455`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net`; `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"monthly-reset"`.
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.
- **Rent & Labour Pouch (Locked):** Active from `2026-12-01` (November untouched), `₹3,000/day` every calendar day, **100% Automatic Cash-Only Sweep** (`min(Due Today, max(0, Available Physical Cash))` — strictly physical Cash, excluding GPay/UPI, never negative closing cash, **no per-day Edit button**, progress bar shows `savedThroughDate`), `Today's net` deducts `₹3,000/day` on active days, Monthly Statements accrue reserve while unsettled and replace with actual Rent + Labour on settlement (leftover defaults to Owner Profit; zero double-counting). Nightly Cash Count UI removed; rare Drawer Adjustments tucked under `Opening cash` / `Adjust`.

## Exact Next Step (Next Session)
1. Install the updated `v1.1` `app-debug.apk` over the existing app on Mother's Android phone (no uninstall needed) and verify live sync across Android, iPhone, and Mac.
2. Smoke-test `https://rashmi-products.vercel.app` (December Pouch bar, `Online / UPI` tab, sync status) and continue collecting daily field feedback.
