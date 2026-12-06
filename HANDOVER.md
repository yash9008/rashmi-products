# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/ui-hill-climb`)
- **4-Round Screenshot-Driven UI Hill-Climb (`6.6/10 → 8.6/10` Council Avg):** Evaluated all 4 tabs (`Daily Cashbook`, `Online / UPI`, `Udhari`, `Statements`) across desktop (`1440×900`) and mobile (`390×844`) with 3 blind specialist critics (`critic-visual-craft`, `critic-ledger-ux`, `critic-responsive-polish`), followed by final surgical polish.
- **Shared Shell & Typography:** Added `--surface-warm` (`#FAF9F5`), separated primary sidebar nav pills from contextual day lists (`Cashbook Days` / `Online / UPI Days` hidden on `Udhari` & `Statements`), standardized the `56px` `TopBar` across all 4 tabs, fixed mobile `Statements` header truncation with a 2-row `< Month >` stepper, and collapsed mobile search behind a toggle icon.
- **Daily, Online, Udhari & Statements Polish:** Added hero-scale KPI contrast with uniform caption baselines, toned setup links to neutral ink, removed the empty `48px` `Split | Table` bar (desktop toggle moved to header; mobile uses 1-tap `Income | Expenses | Table` tabs + scrollbar-free faded chips), aligned *rojmel* composers, moved `Credit given today` to a full-width flush-right band, removed cash-only shop chips from `Online / UPI`, stacked `PouchBar` on mobile, added a proportional Inflow/Outflow bar & left Y-axis gutter chart on `Statements`, and updated `DESIGN.md`.

## Current State & Important Notes
- **Web Branch (`feature/ui-hill-climb`):** Committed locally; `tsc`, `eslint`, `next build`, and `impeccable detect` all pass with zero issues. Not yet merged to `main` or pushed to GitHub/Vercel.
- **Web Production (`main`):** Deployed via GitHub/Vercel at `https://rashmi-products.vercel.app` with Shared Business PIN & Supabase sync.
- **Android APK (`main`):** Updated `v1.1` `app-debug.apk` built at `app/build/outputs/apk/debug/app-debug.apk` (Room v3 non-destructive `MIGRATION_2_3`).

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#1C1B18` / `#116B48` / `#B45309` / `#BE3455`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net`; `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"monthly-reset"`.
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.
- **Rent & Labour Pouch (Locked):** Active from `2026-12-01` (November untouched), `₹3,000/day` every calendar day, **100% Automatic Cash-Only Sweep** (`min(Due Today, max(0, Available Physical Cash))` — strictly physical Cash, excluding GPay/UPI, never negative closing cash, **no per-day Edit button**, progress bar shows `savedThroughDate`), `Today's net` deducts `₹3,000/day` on active days, Monthly Statements accrue reserve while unsettled and replace with actual Rent + Labour on settlement (leftover defaults to Owner Profit; zero double-counting). Nightly Cash Count UI removed; rare Drawer Adjustments tucked under `Opening cash` / `Adjust`.

## Exact Next Step (Next Session)
1. Review the polished `feature/ui-hill-climb` web UI locally (`npm run dev`) and confirm merging into `main` + pushing to GitHub/Vercel (`https://rashmi-products.vercel.app`).
2. Install the updated `v1.1` `app-debug.apk` over the existing app on Mother's Android phone and verify live sync across Android, iPhone, and Mac.
