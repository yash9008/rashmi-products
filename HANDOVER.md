# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (18 Dec) — Readable Monthly Statements Redesign (Web/PWA)
- **Mother-friendly Statements summary (`StatementKpiStrip`):** Replaced the dense 8-stat Earned Profit + Total Outflow cards with a 2-card layout — (1) `Monthly Account (हिशोब)` showing `Total Sales (एकूण जमा) − Expenses (खर्च) = Monthly Profit (एकूण नफा)` with larger readable typography (`13–15px` labels, `28–32px` heroes), Marathi cues, and a quiet `Received Profit (रोख + UPI नफा)` sub-band when Udhari is active; (2) `Cash in Box (रोख शिल्लक)` with a plain 1-line walk (`Opening + Cash In − Cash Out`, adding Float/Deposited only when non-zero) paired with a `48px` tappable `Pending Udhari (बाकी उधारी)` row.
- **Owner-first order & collapsible analytics (`MonthlyStatementView`):** Replaced `MTD` with plain date ranges (`1–18 Dec` / `This month`); moved `Products Sold`, `BreakdownCards`, and `DailyAuditTable` directly below the summary; folded `ProfitBridgeCard`, `StatementChartCard`, and `TreasuryHealthRow` into a collapsible `Detailed Analysis & Charts` drawer (`defaultOpen={false}` on screen, always expanded in `@media print`).
- **Cleaner mobile TopBar (`TopBar.tsx`):** Combined mobile icon-only Print & CSV buttons into one `40px` `⋯` popover with `44px` `Print / Save PDF` and `Export CSV` rows (desktop `PDF`/`CSV` unchanged).
- **Verification:** Added 3 adversarial helper tests (`helpers.test.ts`); `npx tsc --noEmit`, `npm run lint`, `npm test` (`143/143`), `npm run build` all green.

## Current State & Bugs
- **Live (Web):** `feature/statements-readable-redesign` merging into `main` and pushing to `origin/main` for Vercel deploy.
- **Android (`rashmi-products-android`):** Porting the same readable Statements redesign next (note: `feature/cashbook-products`, Room `MIGRATION_8_9`, remains on its branch).
- **Action needed (Supabase SQL Editor):** Ensure `supabase/cashbook-products-migration.sql` (and `supabase/udhari-kg-delivery-migration.sql` if not yet applied) have been executed in Supabase.
- **Local-only untracked files:** `design/`, `elyx.json`, plus pre-existing `package.json` / `package-lock.json` edits (`node: 26.x`, `@types/node`) are not committed.

## Exact Next Step
1. Port the readable Monthly Statements redesign (`Monthly Account` equation + `Cash in Box / Pending Udhari` + owner-first order + collapsible `Detailed Analysis & Charts`) to `rashmi-products-android` and build a fresh APK for Mother's phone.
2. Verify & merge Android `feature/cashbook-products` once ready.
3. Plan deeper Statement product insights (shop × product, daily dispatch) once a full month of item data is available.
