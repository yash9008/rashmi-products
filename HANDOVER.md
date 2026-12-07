# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/remove-pouch` → `main` / `origin/main`, Web + Android `v1.3`)
- **Removed Rent & Labour Pouch (Web `c3b2f0a` + Android `0ab35bf`):** Deleted `PouchBar` / `PouchSettlementSheet` / `PouchBarCard`, stripped daily `₹3,000` reserve & settlement logic from `accounting.ts`, `AccountingEngine.kt`, `CashMetricStrip`, `MonthlyStatementView`, `StatementsScreen`, and `StatementPdfExporter`, while keeping dormant Supabase & Room v3 sync columns intact for zero-downtime backward compatibility.
- **2-Place Cash System & Deploy:** Switched default `cashBoxMode` from `"monthly-reset"` to `"continuous"`, reordered `Cash Box Mode` to `Continuous | Monthly | Fresh ₹0`, relabeled deposits to `Deposit to Bank / Safe` (`Bank / Safe | Owner Draw | Reimburse Me`, defaulting to `"bank"`), added quick `Deposit` links under `Closing cash`, updated `PRODUCT.md`, `DESIGN.md`, `PLAN.md`, and `HANDOVER.md`, and pushed Web `main` (`1bcda00`) to GitHub/Vercel.

## Current State & Bugs
- **No known bugs.** Both repos merged cleanly into `main`.
- **Web (`main` / `origin/main`):** Pushed to GitHub/Vercel (`https://rashmi-products.vercel.app`), verified (`tsc`, `eslint`, `next build` clean).
- **Android (`main`, `v1.3`, `versionCode = 4`):** Verified (`21/21` unit tests, `0` lint errors) with non-destructive Room v3 APK at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.
- **Cloud Sync Note:** Live Supabase settings still hold `"monthly-reset"` until tapped once (`Adjust → Continuous`) on any synced device.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#FAF9F5` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net` (`Cash In − Cash Out`); `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"continuous"`.
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) are entered as regular expenses at month-end; surplus cash moved to Bank/Safe is logged via `Deposit to Bank / Safe` (`cashDeposited`, defaulting to `"bank"`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Install the updated `v1.3` `app-debug.apk` on Mother's Android phone, switch `Adjust → Continuous` once on any device so Cloud Sync updates all devices, and verify live sync across Android, iPhone, and Mac.
2. Collect ongoing field feedback and prepare signed Android Release APK (export JSON backup first before switching).
