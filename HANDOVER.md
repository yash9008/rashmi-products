# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (30–31 Dec) — Desktop Cashbook Option C (`feature/desktop-cashbook-option-c` → `main`)
- **3-Pane Command Desktop Cashbook (`lg:`+, keeping existing Obsidian / Warm Paper theme):**
  - **Collapsible Icon Rail ([AppSidebar.tsx](src/components/AppSidebar.tsx)):** Desktop Cashbook defaults to a crisp `56px` icon rail with Expand/Collapse toggle to restore the full `232px` sidebar anytime; other tabs remain `232px` until their turn.
  - **Slim 1-Row Treasury Ticker ([CashMetricStrip.tsx](src/components/CashMetricStrip.tsx)):** Warm-tinted Closing Cash hero + `Box cash +/−₹X today` pill + `Cash in − Cash out` proof + compact `Bundled / New (10d)` pill, inline Income / Expenses / Today's net cells, and `Opening · Verify pouch · Deposit →` actions; mobile/tablet untouched.
  - **Left `People & Pouch` Rail ([CashbookPeopleRail.tsx](src/components/CashbookPeopleRail.tsx), [cashbook-people-rail.ts](src/lib/cashbook-people-rail.ts)):** Sits beside the 50/50 *rojmel* columns with `All people`, active profiles (incl. UPI-only) + `Unassigned`, 1-click person filtering, and inline `Handed over / ✓ In pouch` toggle.
  - **Desktop Per-Person Grouping ([LedgerWorkspace.tsx](src/components/LedgerWorkspace.tsx)):** Added `By person | Flat` toggle (defaults to `By person`, auto-flattens under active person filter) with paise-safe subtotals in both split columns.
- **Verification:** `npm test` (`287/287` incl. 3 new adversarial tests in `cashbook-people-rail.test.ts`), `npx tsc --noEmit`, `npm run lint`, `npm run build` all green; zero schema/sync/accounting-math changes.

## Current State & Bugs
- **Live (`main` pushed to `origin/main` → Vercel auto-deploy):** Mobile/PWA Cashbook clarity (`6b39c0c`) + Desktop Cashbook Option C live. Android port of the 2 PWA fixes is running in a dedicated thread in `rashmi-products-android`.
- **Local-only untracked/unstaged files:** Web checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package-lock.json`.

## Exact Next Step
1. Roll out **Option C (3-Pane Command)** one tab at a time in order: **Udhari** (`feature/desktop-udhari-option-c`) → **Pre-Orders** → **Statements**.
