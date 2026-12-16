# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (16 Dec) — Hybrid Order-Linked + FIFO Udhari Payments (`feature/udhari-order-payments`)
- **2-Pass Allocation (Web + Android):** Added optional `orderId` to `UdhariPayment` (`udhari_payments.order_id` in Supabase via `supabase/udhari-payment-order-id-migration.sql` — applied live in production — and Room `MIGRATION_6_7` on Android). Pass 1 settles targeted orders directly (spilling overpayment or dangling/deleted `orderId` into the shared pool); Pass 2 drains lump-sum `On account` payments + overflow oldest-first.
- **UI & Timeline Clarity (Web + Android):** Per-order `Pay ₹X` opens an order-anchored payment bar/sheet (`For: <Product> · <Date>` + 1-tap `On account` switch); top `Record Payment` stays customer-level lump-sum; payment rows display `For <Product> · <Date>` or `On account`.
- **Sync & Safety:** Preserved `orderId` across Cashbook linked-entry edits, sync push/pull merges, JSON codec/storage normalization, and null-safe server validation with pre-migration fallback.
- **Verification:** Web `npx tsc --noEmit`, `npm run lint`, `npm test` (111/111), `npm run build` all green; Android `./gradlew testDebugUnitTest compileDebugKotlin` green (`BUILD SUCCESSFUL`).

## Current State & Bugs
- **Live:** Merged Web `feature/udhari-order-payments` into `main` and pushed to `origin/main` (Supabase migration applied live); merged Android `feature/udhari-order-payments` into local `main`.
- **Open:** None on Web.

## Exact Next Step
1. Verify Vercel deployment reflects `origin/main` and test recording an order-specific Udhari payment live.
2. Android parity: port the 3-tab nav + Online entry action (`rashmi-products-android`), then build & install updated APK (now including Room v7 `orderId`).
