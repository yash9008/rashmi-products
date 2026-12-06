# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/robin-approved-ui` → `main`)
- **3-Round Benchmark-Calibrated Council UI Overhaul (`6.73/10 → 8.83/10`):** Calibrated against live competitive benchmarks (Mercury & Capy), beating Capy overall and winning Color, Contrast & Warmth (`9.2`), then fast-forward merged into `main` (`08965fc`).
- **Typography, Surfaces & Controls:** Created unified `CurrencyAmount` (`en-IN` tabular numerals, Unicode minus `−`, `0.68em` hero `₹`), refined Warm Paper & Ink (`#F7F6F2` / `#191815` / `#0F6A47` / `#C02E4F`) with zero drop shadows on bordered sheets, joined compound entry composers (`[ Party | ₹ Amount | + Add ]`), distinct `strokeWidth={1.6}` tab icons (`BookOpen`, `QrCode`, `HandCoins`, `BarChart3`), and updated `DESIGN.md`.
- **Ledger, Statements & Mobile Ergonomics:** Unboxed hairline KPI strips, authentic *rojmel* totals footers across Split & Table views, full-width `Credit given today` band, tonal Udhari selection, focused `Days 1–10 | All 31d` statement chart, mobile 4-tab bottom bar, and zero-clipping stacked mobile cards.

## Current State & Important Notes
- **Web (`main`):** At `08965fc` + docs update; `tsc`, `eslint`, and `next build` pass cleanly on `main` (`impeccable detect` passed at `08965fc`). Local `main` is ahead of `origin/main` (not pushed to GitHub/Vercel yet — waiting for user confirmation).
- **Web Production (`origin/main`):** Live at `https://rashmi-products.vercel.app` with Shared Business PIN & Supabase sync.
- **Android APK (`main`):** `v1.1` debug APK (20 MB, Room v3 non-destructive `MIGRATION_2_3`) at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net`; `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"monthly-reset"`.
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.
- **Rent & Labour Pouch (Locked):** Active from `2026-12-01` (November untouched), `₹3,000/day` every calendar day, **100% Automatic Cash-Only Sweep** (`min(Due Today, max(0, Available Physical Cash))` — strictly physical Cash, excluding GPay/UPI, never negative closing cash, **no per-day Edit button**, progress bar shows `savedThroughDate`), `Today's net` deducts `₹3,000/day` on active days, Monthly Statements accrue reserve while unsettled and replace with actual Rent + Labour on settlement (leftover defaults to Owner Profit; zero double-counting). Nightly Cash Count UI removed; rare Drawer Adjustments tucked under `Opening cash` / `Adjust`.

## Exact Next Step (Next Session)
1. Push `main` to GitHub/Vercel (`https://rashmi-products.vercel.app`) once confirmed by user.
2. Install the updated `v1.1` `app-debug.apk` on Mother's Android phone and verify live sync across Android, iPhone, and Mac.
