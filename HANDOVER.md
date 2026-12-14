# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (14 Dec) — Cashbook Page UI Revamp (merged `1cbe78a`)
- **Shipped:** `feature/cashbook-revamp` (19 commits) merged to `main` and pushed to `origin/main` (`1cbe78a`); Vercel deploys from this head.
- **Header:** `All | Cash | UPI` + `Split | Table` now share the page header row (hairline divider between them). The old `Show [All|Cash|UPI]` strip is gone — a non-`All` scope shows a quiet `Pouch only · Cash rows` / `UPI only · Online rows` cue with `Show all`. Filter state lives in `page.tsx` behind the same date-reset guard; Table view no longer owns a duplicate mode toggle.
- **KPI strip (5 → 4 cards):** `lg:grid-cols-[1.55fr_1fr_1fr_1fr]`. The cash-box hero is the only accented card — `CLOSING CASH` + 32px numeral, tonal `CASH FOR BOX` pill (`cashDayNet`, suppressed in shortfall), in-card hairline footer (`Opening ₹x` + origin, `Float`/`Dep`, `Deposit →`). Income / Expenses / Day net at 22px with `Cash ₹x · UPI ₹y` sub-lines; Day net shows channel **nets**; mobile stacks `Cash ₹x` / `UPI ₹y` with no mid-digit clipping.
- **Rojmel:** semantic `border-t-income/expense`; count on the title line and `Shops · Direct` right-aligned (one line at `xl`, two-line block at `lg`); composer meta row is `Cash | UPI · Shop | Direct` with `+ Note`/`+ Udhari` parked right (MODE/CHANNEL labels gone); a container query reserves the wrapped height only for narrow columns, so both composers' rows share one Y at 1024 and 1200; neutral `Shop/Direct` badges; amounts never hide (reserved slot left of the figure); expanded groups sit on an inset `border-l-2` rail; `title` on truncated names.
- **Tests:** new `npm test` script (61 unit cases, 6 suites) and `tests/visual/cashbook.spec.ts` (32 Playwright specs total) on a mocked `/api/sync/pull` fixture with `/api/sync/push` aborted and the clock frozen at 2026-12-13.
- **Process:** single-chair council loop, 9 scored rounds (8.5 / 9 / 8.5 / 9 / 8 / 8.5 / 8.8 / 8.7), bar 9.5 not reached. Round 10 was cancelled on the owner's "stop, ship and merge"; its findings are listed below.

## Current State & Bugs
- **Live:** `main` = `origin/main` = `1cbe78a`. A local `next dev` may hold :3000 for preview — free it (`lsof -ti :3000 | xargs kill`) before `npm run test:visual`.
- **Open (behaviour, from the cancelled round 10):**
  1. Table view headings ignore the scope filter (`Income · जमा` while scope is `Cash`; Split correctly renders `Cash Income · रोख जमा`).
  2. Table view at 375 overflows horizontally — amount columns sit beyond the fold inside `overflow-x-auto`.
  3. Filtered table empty hint still says “Use the quick-add bar above” instead of clear-search guidance.
  4. Table toolbar counts (`All (10) Income (6) …`) ignore the active search.
- **Open (evidence only):** UPI scope has no test or baseline; group-header and credit-band `title`s are unasserted.
- **Locked (unchanged):** Zoho token system (`DESIGN.md` updated for the 4-card strip and the scoped heading cue); Online/UPI stays a `mode`; `src/lib/accounting.ts`, `src/lib/sync-*`, `src/types/*` and the Supabase schema untouched by this revamp; `data/ledger.json` byte-identical.

## Exact Next Step
1. Verify the Vercel deploy of `1cbe78a` renders the new Cashbook (header scope filter, 4-card strip, `lg` two-line band, Day-net nets) on desktop + mobile, light + dark.
2. Small ticket for items 1–4 above plus the two evidence gaps (table scope headings, 375 table fit, filtered hint, toolbar counts, UPI-scope spec, title assertions).
3. Android parity: port the header scope filter + 4-card cash-box strip to `rashmi-products-android`.
