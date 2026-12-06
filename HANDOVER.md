# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/robin-approved-ui` → `main`, Web + Android `v1.2`)
- **Web 3-Round Council UI Overhaul (`6.73/10 → 8.83/10` → `main`):** Calibrated against live benchmarks (Mercury & Capy), beating Capy overall and winning Color, Contrast & Warmth (`9.2`), merged (`08965fc`) and pushed to GitHub/Vercel (`https://rashmi-products.vercel.app`).
- **Android `v1.2` Robin-Approved UI Overhaul (`versionCode = 3` → Android `main`):** Ported `DESIGN.md` tokens (`#FAF9F5` warm bands, `#191815` ink, `#0F6A47` income, `#C02E4F` expense, `#E6E2D9` hairlines), `RupeeVariant.HERO` scaled `₹`, clean 4-tab tonal `WarmBottomNavBar`, unboxed `32.sp` hero strips, *rojmel* totals footers (`Total Cash In / Out`, `Total UPI In / Out`), Statements Inflow/Outflow ratio bar, and `Days 1–N | All Md` cashflow chart switcher (`21/21` unit tests + lint + `assembleDebug` passing).

## Current State & Important Notes
- **Web (`main` / `origin/main`):** Deployed via GitHub/Vercel at `https://rashmi-products.vercel.app` with Shared Business PIN & Supabase sync (`tsc`, `eslint`, and `next build` verified clean).
- **Android APK (`main`):** Updated `v1.2` debug APK (`20M`, `versionCode = 3`, Room v3 non-destructive `MIGRATION_2_3`) built at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#FAF9F5` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net`; `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"monthly-reset"`.
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.
- **Rent & Labour Pouch (Locked):** Active from `2026-12-01` (November untouched), `₹3,000/day` every calendar day, **100% Automatic Cash-Only Sweep** (`min(Due Today, max(0, Available Physical Cash))` — strictly physical Cash, excluding GPay/UPI, never negative closing cash, **no per-day Edit button**, progress bar shows `savedThroughDate`), `Today's net` deducts `₹3,000/day` on active days, Monthly Statements accrue reserve while unsettled and replace with actual Rent + Labour on settlement (leftover defaults to Owner Profit; zero double-counting). Nightly Cash Count UI removed; rare Drawer Adjustments tucked under `Opening cash` / `Adjust`.

## Exact Next Step (Next Session)
1. Install the updated `v1.2` `app-debug.apk` over the existing app on Mother's Android phone and verify live sync + updated UI across Android, iPhone, and Mac.
2. Collect ongoing field feedback and prepare signed Android Release APK (export JSON backup first before switching).
