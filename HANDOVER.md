# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (17 Dec) — Udhari `kg` Unit + Optional Delivery Charge + Android Statements Revamp
- **First-Class `kg` Unit (Web + Android):** Widened `ProductUnit` to `"pkt" | "pc" | "kg"`, seeded **Shakarpali (`शंकरपाळी`, kg-only)** and **Ladu (`लाडू`, pc/kg)** with per-customer `kg` rate memory, decimal `kg` input, `piecesPerPacket` stripping on non-packet units, and Marathi WhatsApp bill `${qty} किलो`.
- **Optional `+ Delivery` Charge on `UdhariOrder` (Web + Android):** Added `deliveryCharge` (`amount = qty × rate + delivery`) hidden behind a compact `+ Delivery` toggle, shown as `+ ₹X delivery` on timeline rows and `+ डिलिव्हरी ₹X` on Marathi bills — keeping FIFO/order-linked settlements and Earned Profit intact inside a single Udhari order.
- **Schema & Sync Safety:** Added idempotent `supabase/udhari-kg-delivery-migration.sql` (`products.default_kg_rate`, `udhari_orders.delivery_charge`, widened `CHECK` constraints) with null-safe validation + pre-migration fallback in `src/lib/server/sync-store.ts`, plus Room `MIGRATION_7_8` on Android.
- **Android Statements Lean Revamp:** Modularized `StatementsScreen.kt` (2,271 → 377 lines) into `StatementKpiSection`, `ProfitBridgeCard`, `StatementChartCard` (3-mode Canvas chart + tap-to-audit), `TreasuryMixSection`, `BreakdownSection`, `DailyAuditSection`, and `DayAuditSheet`.
- **Verification:** Web `npx tsc --noEmit`, `npm run lint`, `npm test` (116/116), `npm run build` all green; Android unit tests, `assembleDebug`, `lint`, and fresh root APK verified.

## Current State & Bugs
- **Live:** Merged Web `t3/udhari-kg-delivery-charge` into `main` and pushed to `origin/main`; merged Android `feature/statements-lean-revamp` + `feature/udhari-kg-delivery` into local `main` and rebuilt root debug APK.
- **Action needed:** Run `supabase/udhari-kg-delivery-migration.sql` once in the Supabase SQL Editor (sync stays safe pre-migration via fallback, but `kg` / `delivery_charge` persist server-side once applied).

## Exact Next Step
1. Run `supabase/udhari-kg-delivery-migration.sql` in the Supabase SQL Editor, then edit Khedakar's Shakarpali order to `kg` and test adding a Telpoli order with `+ Delivery` live on `https://rashmi-products.vercel.app`.
2. Install the refreshed Android debug APK on Mother's phone and test the new Statements screen + Udhari `kg`/delivery sync.
3. Port the 3-tab nav + Online entry action to Android (`rashmi-products-android`).
