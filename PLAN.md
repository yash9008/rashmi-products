# PLAN — Rashmi Products (*Rojmel* Cashbook)

**Role:** Milestone roadmap & progress tracker (complementing `HANDOVER.md`, which tracks live session state and locked decisions).

---

## Phase 1: Core Web App & Daily Cashbook (Completed)

- [x] **Daily Cashbook (`जमा | नावे`):** Two-column Split & Unified Table views, top-of-column quick-add composers, Cash/UPI split, autocomplete for repeat parties, and `ReconcileSheet` (`f96d3bf`)
- [x] **Warm Paper & Ink Redesign:** English-primary chrome with `#F7F6F2` canvas, `#F1EFE9` sidebar, `#FFFFFF` ledger sheets, `#1C1B18` ink, tabular INR formatting, and Devanagari support (`eafcebe`)
- [x] **Products Catalog:** Core 4 products (`Puranpoli`, `Telpoli`, `Theple`, `Ukdiche Modak`), custom product support, and per-customer rate memory (`f96d3bf`)
- [x] **Udhari (`उधारी`) Credit Ledger:** Shared `UdhariOrderSheet` drawer, 2-pane Customer Khata, 1-click itemized `WhatsApp Bill` (`Current Unpaid` / `Full History`), and atomic `Record Payment` synced into Cashbook with Undo (`f96d3bf`)
- [x] **Monthly Statements (`Statements` tab):** Calendar-month P&L with safe MoM comparisons, Cash Reconciliation Bridge, Daily Cashflow bar chart, ranked Party/Expense breakdowns, Day-by-Day table, Custom Date Range picker, and A4 Print output (`eafcebe`)
- [x] **Money-Flow & Accounting Audit:** Default `"monthly-reset"` cash box mode, nightly `actualCashCount` carry-forward with variance alerts, `cashAddedSource` / `cashDepositedTarget` + pocket reimbursement tracking, Udhari-linked edit/delete guards, historical `asOfDate` pending Udhari, and Backup confirmation + Undo (`fab446f`)

## Phase 1.5: Cloud Sync & Multi-Device Launch (Completed)

- [x] **Supabase Schema & Migration:** Row-level PostgreSQL tables (`ledger_entries`, `day_reconciliations`, `products`, `udhari_orders`, `udhari_payments`, `ledger_settings`) with RLS enabled and real `data/ledger.json` migrated via `npm run migrate:supabase` (`5e23bec`)
- [x] **Shared Business PIN Auth & Sync API:** `POST /api/auth/pin`, `GET /api/auth/session`, `POST /api/auth/logout`, `GET /api/sync/pull`, `POST /api/sync/push` with 90-day `HttpOnly` cookies (Web) + Bearer tokens (Android) and offline outbox queuing (`5e23bec`)
- [x] **Vercel Production Deployment:** Live at `https://rashmi-products.vercel.app/` with PIN gate verified (`8e5e262`, `82e5099`)
- [x] **Native Android App (Sibling Repo `rashmi-products-android`):** Phases 1–6 shipped with Daily Cashbook, Udhari Khata + WhatsApp Bill, Monthly Statements + A4 PDF export, Room v2 non-destructive migration, bidirectional cloud sync, and debug APK built (`7379698` in Android repo)

## Field Rollout & Production Release (In Progress)

- [x] **Install updated `app-debug.apk` on Mother's Android phone** and connect Cloud Sync to `https://rashmi-products.vercel.app`
- [x] **Verify multi-device live sync** across Mother's Android, iPhone Safari, and Mac laptop
- [ ] **Collect real field feedback** from ongoing daily usage (entry friction, reconciliation flow, WhatsApp bills)
- [x] **Rent & Labour Pouch + Online/UPI Tab + Reconcile Cleanup (`feature/rent-labour-pouch` → `main`):** Supabase SQL migration verified live, Web + Android merged to `main`, Web deployed to Vercel, and `v1.1` `app-debug.apk` built; install updated APK on Mother's phone next
- [x] **Web UI Hill-Climb Polish (`feature/ui-hill-climb` → `main`):** 4-round screenshot-driven Council polish (`6.6/10 → 8.6/10`) across Daily Cashbook, Online / UPI, Udhari, and Monthly Statements on desktop & mobile (`3515ebf`)
- [x] **Robin-Approved Web UI Overhaul (`feature/robin-approved-ui` → `main`):** 3-round benchmark-calibrated Multi-Model Council hill-climb (`6.73/10 → 8.83/10` vs Mercury & Capy) with unified `CurrencyAmount`, unboxed hero KPI strips, joined compound composers, *rojmel* totals footers, distinct semantic tab icons, focused `Days 1–10 | All 31d` cashflow chart, mobile 4-tab bottom bar, and zero-clipping mobile cards (`08965fc`)
- [x] **Android Robin-Approved UI Parity (`v1.2`, `rashmi-products-android` `main`):** Ported `DESIGN.md` Warm Paper & Ink tokens, `RupeeVariant.HERO`, tonal 4-tab nav bar, unboxed KPI strips, *rojmel* footers, and Statements ratio bar + focused chart toggle; verified `21/21` unit tests, lint, and fresh `app-debug.apk` (`versionCode = 3`)
- [x] **Remove Rent & Labour Pouch + 2-Place Cash System Defaults (`feature/remove-pouch` → `main`, Web + Android `v1.3`):** Removed daily ₹3,000 pouch UI and deductions while keeping Supabase & Room v3 sync columns dormant/compatible; switched default `cashBoxMode` to `"continuous"` and highlighted `Deposit to Bank / Safe` across Web (`c3b2f0a`) and Android `v1.3` (`versionCode = 4`, `0ab35bf`)
- [x] **Treasury-Grade Monthly Statements Revamp (`feature/statement-revamp` → `main` / `origin/main`, `016b234`):** 5-pillar rebuild with unboxed 4-column KPI strip, `All Business | Cash | Online / UPI` scope switcher, conditional Attention Strip, itemized Cash Reconciliation waterfall + truthful `100% = Revenue` Allocation bar + clickable Settlement Rails + Udhari Credit Pulse, `Daily Flow | Net Trend` chart with active-day `Avg/day` benchmark & anchored day popover, symmetric Party/Category MoM breakdowns, honest scope-aware Daily Statement table (`Recorded | All | Exceptions`) + right-edge `DayAuditSheet`, 1-click Handoff Presets, UTF-8 CSV export, and A4 Print Handoff Sign-Off
- [x] **Zoho Books Web UI Revamp + Persisted Dark Mode + Statements Alignment (`feature/zoho-ledger-ui` → `main` / `origin/main`, `245297c`):** Deep slate-navy sidebar (`#1E2430`/`#0B1018`), cool workspace canvas (`#F4F6F9`/`#0F141D`), Zoho Blue actions, structured `@utility metric-card`/`metric-label` KPI cards, persisted `"rashmi-theme"` Dark Mode (`ThemeProvider` + zero-FOUC `<head>` script + light-forced `@media print`), and Settlement Rails/Statements alignment polish — all 3 tracks verified via 3-seat UI Council to `≥ 9.5/10`
- [x] **Online / UPI as a Mode, Not a Tab (`feature/upi-as-action` → `main` / `origin/main`, `4c42408`):** Removed the rarely-read 4th tab; `mode: "upi"` is now the only channel marker, entered via the `TopBar` chip / Cashbook rail / `Alt+2` / an inline register composer and read in `Statements → Bank / Online` (scope-labelled month net + day strip above a real editable `fixedMode="upi"` `LedgerWorkspace`). Adds a print-only `ONLINE / UPI REGISTER` appendix with `In / Out / Net` subtotals, an advisory supplier-name hint at ≥ ₹2,000, a pending-Udhari settlement banner routing to the Khata, `Recent Days` UPI markers, and write-level clamps so no path can file into the future — plus a sub-paisa guard that stops a ₹0 row from wedging the sync outbox. Nav is 3 tabs; `OnlineMetricStrip` deleted; `PRODUCT.md` / `DESIGN.md` / `HANDOVER.md` rewritten. Shipped on a zero-open-findings gate (3-seat council 8.3 / 8.6 / 8.8, NIT/TASTE triaged and rejected with reasons).
- [x] **Android "Permanent Record" Trust Pass (`v1.4`, `versionCode = 5`, `feature/permanent-record`, `635ee8a` → `3e069f5`):** Removed swipe-to-delete from Cashbook/Online rows (delete = tap row → Delete → confirm naming party · amount · date, Undo follows) and made the Udhari swipe only *ask*; moved `Restore Sample` / `Clear All` out of the ledger menu into `Cloud Sync → THIS PHONE` behind a warning; added a `CLOSED DAY` seal on past days, a `Closed page` note in the entry sheet, and a `Saved on this phone` page footer carrying the save clock plus `No cloud backup` / `Cloud · 8:44 pm` / `N waiting` / `Sync needs attention`. `31/31` unit tests, `0` lint errors, fresh `v1.4` APK — branch not yet merged or installed on Mother's phone.
- [x] **Udhari Product Actions + Khata Redesign (`feature/udhari-product-actions` → `main` / `origin/main`, `a0df32e`):** Per-order **Edit** (all fields incl. customer; rename-safe — payments travel with a sole-order rename, multi-order renames refused) and per-product **Pay ₹X** with custom partial amounts, on **oldest-first FIFO allocation** (`paidToward`/`remaining` derived in `src/lib/udhari.ts`, no schema/sync change); amount floor enforced in sheet *and* handler against live allocation. Web Khata redesigned within the locked Zoho system: Billed·Paid·Left triad, settled ₹0 + Paid pill, CTA demotion at ≤ ₹0 due, mobile customer chip rail (scroll-aware edge mask), table ≥1024 / master-detail ≥1280, payment grid deferred to `lg:` (tablet clipping fix). Same feature ported to Android (`feature/permanent-record`, 46 unit tests). Gates: web tsc/lint/build + 12/12 new `node:test` allocation cases (partial×2, oldest-first, guard, advance, rename T5–T7, paise, merge, date-reorder); Neon judge rounds 1–2 (2 money blockers found→fixed→confirmed closed) + Neon UI audit (1 tablet-clipping blocker fixed) + independent visual QA ×2. Pushed to `origin/main` and live on Vercel.
- [x] **Earned Profit (incl. Udhari) (`feature/earned-profit-statements` → `main` / `origin/main`, `c228c82`):** Accrual-basis secondary line in Monthly Statements beside cash-basis Net Profit — counts Udhari in the billed month (`netProfit − linkedUdhariCollectedThisMonth + udhariBilledThisMonth`, derived on read, no schema/sync change; linked total walked from in-range ledger entries so orphan/cross-period links can't phantom-subtract). Shown in the Net card (All Business scope, only with Udhari activity), CSV export + earned margin, and Print; MoM earned deltas included. Gates: tsc/lint/build + 9/9 new `accounting.test.ts` cases (cross-month no double count, advance-first, orphan, cross-period link, paise, custom range, MTD MoM) + 12/12 `test:udhari`; Neon judge rounds 1–2 (1 display-arithmetic blocker found→fixed→confirmed closed). Pushed to `origin/main` (`46f10dc`) and verified live on Vercel.
- [ ] **Statements Visual Revamp (`feature/statements-visual-revamp`):** Modularize `MonthlyStatementView.tsx` into `src/components/statements/*` and upgrade visual clarity within the locked Zoho system — promoted Earned vs Cash Profit hero KPIs, visual Income/Expense Source & Profit Bridge card, 3-mode SVG Cashflow/Cumulative Profit chart, visual Cash Box Waterfall + Channel Mix donut + Udhari Collection bar, and dual-tone Party/Category bars (zero accounting/schema changes; Bank/Online register, CSV, and A4 Print preserved)
- [ ] **Port the 3-tab nav + Online entry action to Android** (`rashmi-products-android` still exposes its own UPI tab; same `mode` data, diverging routes)
- [ ] **Ship signed Android Release APK** (export JSON backup from debug build first before switching to release-signed build)

---

## Phase 2: Daily Speed Helpers & Operations Scale

- [ ] **Android 2-tap wholesale shop & expense shortcuts** (and home-screen widget) for rapid road entry
- [ ] **Evening close-day reminder** on Android to prompt nightly cash count & sync
- [ ] **Multi-branch recurring packet dispatch matrix** (inspired by Book 2's `भिडे` grid for `पु.पो.` / `ते.पो.` across outlets)
- [ ] **Customize `README.md`** (replace default `create-next-app` boilerplate with project overview and links to `PRODUCT.md`, `DESIGN.md`, `SYNC_SETUP.md`)

---

## Explicitly Out of Scope (Non-Goals)

- **No Android `NotificationListenerService` GPay scraping** (unreliable on Indian OEMs; walk-in UPI stays manual)
- **No native iOS app** (iPhone & Mac use the Vercel web app)
- **No WhatsApp export on Monthly Statements** (Print/PDF only; WhatsApp billing stays inside Udhari)
