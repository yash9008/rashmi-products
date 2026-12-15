# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (15 Dec) — Cashbook Revamp Leftovers (merged `a19d567`)
- **Shipped:** `feature/cashbook-leftovers` (`0cc26e3`) merged to `main` (`a19d567`) and pushed to `origin/main`; Vercel deploys from this head.
- **Table scope parity:** Table headings now mirror Split — `Cash Income · रोख जमा` / `Cash Expenses · रोख खर्च`, `UPI Income · जमा` / `UPI Expenses · खर्च`, and plain `Income · जमा` / `Expenses · नावे` in All. `Mode` column is hidden whenever the header scope is not `All`; `Credit given today` also hides in UPI scope. `Log as:` labels unchanged.
- **375px Table fit:** below `sm` the table uses fixed columns (Party auto, Income `w-20`, Expenses `w-36`), `Mode` is `hidden sm:table-cell`, Party names truncate with `title`, and UPI rows carry a quiet inline UPI badge (cash stays clean). Scoped headings wrap inside their columns; footer uses a conditional hidden-SM `Mode` filler cell instead of `colSpan`, so Total / Income / Expenses stay aligned. Zero horizontal overflow in All and Cash scopes.
- **Toolbar + empty state:** `All (N) / Income (N) / Expenses (N)` counts now follow the active search; filtered empty table says “Clear the active search or filters to see all entries.” while a blank day keeps the quick-add hint.
- **Tests:** added 5 Playwright specs (UPI scope + new dark baseline `cashbook-filter-upi-dark.png`, title/truncation coverage, 375px All/Cash overflow + footer alignment, heading parity, search counts/empty state) — visual suite now 37 specs. Gates on main: tsc, lint, 61 unit tests, 37 visual tests, production build all green.
- **Locked (unchanged):** `src/lib/accounting.ts`, `src/lib/sync-*`, `src/types/*`, `data/ledger.json`, and Supabase schema untouched.

## Current State & Bugs
- **Live:** `main` = `origin/main` (merge `a19d567`, feature `0cc26e3`; this handover is the next docs commit). Vercel deploys from `main`.
- **Open:** none from the round-10 leftovers; all six items closed with tests + baseline.
- **Mobile Table layout note:** `<sm` uses `max-sm:table-fixed` with Income 80px / Expenses 144px and wrapping scoped headings; desktop Table unchanged (existing `cashbook-table-dark.png` baseline still passes).
- **Design docs:** `DESIGN.md` updated for table scope parity, hidden Mode + inline UPI cue, and credit-band UPI hiding.

## Exact Next Step
1. Verify the Vercel deploy of current `main` (merge `a19d567` + handover docs) renders the Cashbook Table scope headings, 375px fit, and UPI scope on desktop + mobile.
2. Android parity: port the header scope filter + 4-card cash-box strip (`rashmi-products-android`), matching Web table scope rules where applicable.
3. Continue roadmap: Port 3-tab nav + Online entry action to Android, then ship signed release APK.
