# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/remove-pouch` on Web + Android `v1.3`)
- **Removed Rent & Labour Pouch (Web + Android):** Deleted `PouchBar` / `PouchSettlementSheet` / `PouchBarCard`, stripped daily `₹3,000` reserve & settlement logic from `accounting.ts`, `AccountingEngine.kt`, `CashMetricStrip`, `MonthlyStatementView`, `StatementsScreen`, and `StatementPdfExporter`, while keeping dormant Supabase & Room v3 sync columns intact for zero-downtime backward compatibility.
- **2-Place Cash System Defaults:** Switched default `cashBoxMode` from `"monthly-reset"` to `"continuous"` across Web and Android, reordered `Cash Box Mode` to `Continuous | Monthly | Fresh ₹0`, relabeled deposits to `Deposit to Bank / Safe` (`Bank / Safe | Owner Draw | Reimburse Me`, defaulting to `Bank / Safe`), and added quick `Deposit to Bank/Safe` / `Deposit` links under `Closing cash`.

## Current State & Important Notes
- **Web (`feature/remove-pouch`, committed locally — awaiting user confirmation to merge to `main` & deploy):** Next.js 16 app verified locally (`tsc`, `eslint`, `next build` pending merge/deploy to `main` after user confirmation).
- **Android APK (`feature/remove-pouch`, `v1.3`, `versionCode = 4`):** Built with non-destructive Room v3 compatibility at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.
- **Live Cloud Sync Note:** Existing Supabase settings still hold `"monthly-reset"` until switched once on any device (`Adjust → Continuous`), which then syncs to all devices.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#FAF9F5` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net` (`Cash In − Cash Out`); `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"continuous"`.
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) are entered as regular expenses at month-end; surplus cash moved to Bank/Safe is logged via `Deposit to Bank / Safe` (`cashDeposited`, defaulting to `"bank"`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step (Next Session)
1. Confirm and merge `feature/remove-pouch` → `main` (and push Web to trigger Vercel deploy).
2. Install the updated `v1.3` `app-debug.apk` on Mother's Android phone, switch `Adjust → Cash Box Mode → Continuous` once so Cloud Sync propagates it, and verify live sync across Android, iPhone, and Mac.
