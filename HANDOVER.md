# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (18 Dec) — Cashbook Products, Per-Shop Rate Cards & Statements Breakdown
- **Cashbook Multi-Product Entries:** Added optional `items?: SaleLineItem[]` on income entries via an inline `+ Items` strip (4 daily products first: Puranpoli, Ukdiche Modak, Telpoli, Theple + `+ More`), aligned desktop ledger grid, spinner-free inputs, 44px mobile card rows, auto-sum + manual cash round-off override (`Items ₹X · Paid ₹Y` + `Match`), row summary pills, and edit/clear support. Expenses & Udhari-linked entries never attach items; `accounting.ts` untouched.
- **Shared Per-Shop Rate Cards:** Added synced `partyRates` (`ledger_settings.party_rates`) with precedence `saved → history → catalog default`, auto-saved from both Cashbook and Udhari (and carried over on Udhari rename), plus `ShopRatesSheet` (sidebar + Cashbook strip) to edit shop rates, `Counter`, or `Catalog Defaults`.
- **Statements `Products Sold` Card:** Added `ProductSalesCard` + `src/lib/product-analytics.ts` combining Cashbook + Udhari quantities & revenue (zero double-counting on Udhari payments, delivery excluded from product revenue), honoring `All Business | Cash | UPI` and `All | Wholesale | Direct` filters, with coverage footer for ₹-only entries.
- **Backward-Compatible Sync & Schema:** Added idempotent `supabase/cashbook-products-migration.sql` (`ledger_entries.items`, `ledger_settings.party_rates`) with pre-migration fallbacks and older-Android preservation (`undefined` preserves, `[]` clears).
- **Verification:** Neon audit (0 blockers) + UI craft polish; `npx tsc --noEmit`, `npm run lint`, `npm test` (`134/134`), `npm run build` all green.

## Current State & Bugs
- **Live (Web):** Merging `feature/cashbook-products` into `main` and pushing to `origin/main` for Vercel deploy.
- **Android (`rashmi-products-android`):** Port in progress on `feature/cashbook-products` (Room `MIGRATION_8_9`, sync parity, Warm Paper UI); will verify & merge once finished.
- **Action needed (Supabase SQL Editor):** Run `supabase/cashbook-products-migration.sql` (and `supabase/udhari-kg-delivery-migration.sql` if not yet run) so new columns persist in cloud sync.

## Exact Next Step
1. Run `supabase/cashbook-products-migration.sql` in the Supabase SQL Editor.
2. Verify & merge Android `feature/cashbook-products` once the build/tests finish, refresh APK via `./make-apk.sh`, and install on Mother's phone.
3. Plan deeper Statement product insights (shop × product, daily dispatch) at month-end once next month has full product data from Day 1.
