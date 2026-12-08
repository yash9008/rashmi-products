# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/zoho-ledger-ui` → `main` / `origin/main`)
- **Zoho Books Web UI Revamp (3-round UI Council → `9.5 / 9.6 / 9.5`):**
  - Cool Zoho workspace (`#F4F6F9`), deep slate-navy left sidebar (`#1E2430`), crisp `#FFFFFF` top bar & structured KPI cards (`@utility metric-card` / `metric-label`), `#F8FAFC` table headers/footers, Zoho Accounting Blue (`#2563EB`) primary CTAs, and WCAG AA semantic text tokens (`--income: #047857`, `--expense: #B91C1C`, `--udhari: #B45309`, `--muted-foreground: #475569`).
  - Shared `ui/` primitives (`button`, `input`, `table`, `badge`, `sheet`, `toggle-group`, `sonner`) updated natively with zero specificity hacks.
- **Persisted Dark Mode Toggle (2-round UI Council → `9.5 / 9.6 / 9.5`):**
  - `ThemeProvider` (`localStorage` `"rashmi-theme"` + cross-tab sync + private-mode fallback via `useSyncExternalStore`), zero-FOUC `<head>` script in `layout.tsx`, full Zoho Dark surface stack (`#0B1018` rail → `#0F141D` canvas → `#161D29` cards → `#1C2536` chrome), accessible toggles in sidebar/mobile TopBar/PinGate, and light-forced `@media print`.
- **Statements Page Alignment & Polish (3-round UI Council → `9.5 / 9.5 / 9.5`):**
  - Shared responsive `railGridClass` in Settlement Rails (exact header-to-value pixel alignment, 3-col mobile layout, `lg`/`xl` split tracks), aligned 40px Treasury headers, single-sign Cash Reconciliation waterfall, `flex-1 min-w-0` bar-aligned X-axis ticks, `flex-row-reverse` sortable net headers with visible `ChevronsUpDown`, and `DayAuditSheet` channel parity.

## Current State & Bugs
- **No known bugs.** Merged into `main` (`245297c`) and pushed to `origin/main` / Vercel (`https://rashmi-products.vercel.app`).
- **Web (`main`):** Verified (`npx tsc --noEmit`, `npm run lint`, `npm run build` all pass cleanly).
- **Android (`main`, `v1.3`, `versionCode = 4`):** Unchanged this session (still Warm Paper & Ink); debug APK at `/Users/yashsawant/Documents/Projects/rashmi-products-android/app/build/outputs/apk/debug/app-debug.apk`.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System (Web):** Zoho Books–inspired Light & Dark accounting ledger (slate-navy sidebar, cool canvas, Zoho Blue actions, semantic emerald/red/amber accounting accents, persisted `"rashmi-theme"` Dark Mode, light-forced A4 print); Android stays unchanged until explicitly ported.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`); `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both with channel scope (`All Business | Cash | Online / UPI`); default `cashBoxMode` is `"continuous"`.
- **2-Place Cash System (No Daily Pouch):** Physical Cash Box (`Closing cash`) carries continuously; Rent (`भाडे`) and Labour (`मजुरी`) entered as month-end expenses; surplus cash moved via `Deposit to Bank / Safe` (`cashDeposited`).
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`); repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.

## Exact Next Step
1. Verify the Zoho Books Light & Dark UI + Statements alignment live on `https://rashmi-products.vercel.app` (Mac & iPhone).
2. Optionally port the Zoho Books UI & Dark Mode (or 5-pillar Statements parity) to the Android app when requested.
