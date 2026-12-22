# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (22 Dec) — Concept 1 ("Slice Flow") Mobile PWA Redesign (`feature/slice-mobile-flow` → `main`)
- **Calm Slice-Style Mobile Cashbook (`<sm`):** Replaced the cramped inline mobile composer with a centered `Closing Cash in Box` hero (with centered `PouchCheckpointStatus` pill, past-date-aware delta pill, and aligned Opening/Verify/Deposit footer), 2 side-by-side `rounded-2xl` `Income · जमा` / `Expenses · खर्च` stat cards, harmonized `PouchHandoffStrip`, calm **Today's Activity** monogram feed, fixed `<sm` `Table` view (no duplicate filter bar or badge-on-number overlap), and a floating **`+ Income` | `+ Expense`** dock above the bottom tab bar.
- **Dedicated Zero-Keyboard-Clash Mobile Entry Sheet (`MobileCashbookEntrySheet.tsx`):** `92dvh` bottom sheet with `overscroll-contain` body and sticky bottom save bar; 1-tap shop/expense chips with lazy `Other / Search` (zero auto-keyboard pop), `Repeat last`, pending-Udhari direct settle jump, Product Stepper Cards with saved rates + emerald highlight, `By <profile>` attribution, and editable round-off Total.
- **Mobile Udhari Master-Detail (Option A) & Pre-Orders Polish:** Replaced the `<sm` horizontal Udhari customer rail with a full-width vertical customer list → drill-in Statement view (`← All Customers` sticky back bar, floating `+ New Order` hidden in detail view); polished mobile Pre-Orders hero, stacked status/search controls, and sticky save bars in `UdhariOrderSheet` & `PreOrderSheet`; aligned `DispatchMatrixSheet` header (`⋯`/`×`), safe-area insets, and `44px` controls.
- **Unified `pkt | pc | kg`, Quick Weight Chips & Inline Add Item:** All products across `ShopRatesSheet` and entry sheets now toggle & save `pkt | pc | kg` (priced in `kg` with `250g · 500g · 1kg` quick chips), plus an inline **`+ Add new item`** form inside `Shop Rates` wired to the shared product catalog.
- **Verification & Council:** Zero changes to `src/lib/*`, API routes, sync logic, or Supabase schema; Desktop (`1440×900`) two-column *rojmel* untouched. Two rounds of 3-seat Council + `impeccable` screenshot audits resolved all blockers. `tsc`, `lint`, `npm test`, `npm run build` (`14/14` routes), and `390×844` / `1440×900` Light/Dark Playwright checks green.

## Current State & Bugs
- **Live (`main` on Web & Android `v1.8`):** Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + quick weight chips + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff & guardrail (`feature/pouch-verify-cutoff`), Warm Paper & Obsidian theme + 4-page visual elevation, Public `/landing` showcase, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Note:** Playwright visual-regression snapshots (`tests/visual/*.png`) are on the prior palette if `npm run test:visual` is run locally — refresh baselines on demand with `--update-snapshots`.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Test the live Vercel PWA on iPhone (`https://rashmi-products.vercel.app`) across Cashbook `+ Income`/`+ Expense`, Udhari Master-Detail, Dispatch Matrix, and Shop Rates (`pkt | pc | kg` + `+ Add new item`).
2. On Mother's phone, install **`v1.8`** in-app via Cloud Sync → **Check for app update**.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
