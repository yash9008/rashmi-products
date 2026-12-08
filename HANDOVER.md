# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/statement-revamp` → `main` / `origin/main`)
- **5-Pillar Treasury-Grade Statements Revamp (`18c8884`, merged `016b234` & pushed to Vercel):**
  - Unboxed 4-column hairline KPI strip + `All Business | Cash | Online / UPI` scope switcher + dynamic period subtitle + conditional Attention Strip (`Filter exceptions →`).
  - 2-column Treasury Row: itemized Cash Reconciliation waterfall (`Deposited to Bank / Safe`, `Owner Draw`, `Reimbursed to Pocket`, count variance) paired with truthful `100% = Revenue` Allocation bar, clickable Settlement Rails (`Physical Cash` vs `Online / UPI`), and Udhari Credit Pulse.
  - Upgraded Daily Cashflow chart (`Daily Flow | Net Trend`, active-day `Avg/day` benchmark line, centered percentage X-axis ticks, anchored day popover with `Inspect day →`).
  - Symmetric `Income by Party` & `Expenses by Category` breakdowns (same-period MTD MoM deltas on both sides, `Top 3 = X%` badges, always-visible share bars, Top-6 expanders).
  - Audit-grade Daily Statement table (`Recorded | All | Exceptions`, honest scope-specific columns, sortable Date/Day Net, mobile cards), new right-edge `DayAuditSheet` on row click, 1-click Handoff Presets + UTF-8 CSV export in `TopBar`, and A4 Print letterhead + Handoff Sign-Off footer.

## Current State & Bugs
- **No known bugs.** Feature merged into `main` (`016b234`) and pushed to `origin/main` / Vercel (`https://rashmi-products.vercel.app`).
- **Web (`main`):** Verified (`npx tsc --noEmit`, `npm run lint`, `npm run build`, `impeccable detect` clean, live desktop & mobile screenshots inspected).
- **Android (`main`, `v1.3`, `versionCode = 4`):** Unchanged this session; debug APK at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#FAF9F5` / `#191815` / `#0F6A47` / `#B45309` / `#C02E4F`, zero purple, zero drop shadows, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`); `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both with a channel scope filter (`All Business | Cash | Online / UPI`); default `cashBoxMode` is `"continuous"`.
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) are entered as regular expenses at month-end; surplus cash moved to Bank/Safe is logged via `Deposit to Bank / Safe` (`cashDeposited`, defaulting to `"bank"`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Verify the revamped Statements tab live on `https://rashmi-products.vercel.app` (iPhone & Mac).
2. Optionally port the 5-pillar Statements parity (Channel Scope, itemized Cash Bridge, Expense MoM, Day Audit sheet) to Android `StatementsScreen`, or prepare the signed Android Release APK.
