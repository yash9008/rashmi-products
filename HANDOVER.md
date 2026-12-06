# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (`feature/rent-labour-pouch` off `main`, `main` untouched)
- **Android App Parity (`/Users/yashsawant/Documents/Projects/rashmi-products-android`, `feature/rent-labour-pouch`):** Implemented the 100% Automatic Cash-Only Rent & Labour Pouch (`AccountingEngine.kt`, `LedgerMutator.kt`, `StoreCodec.kt`, `PouchBarCard.kt`, `PouchSettlementSheet.kt`), dedicated 4th `Online` bottom tab (`OnlineScreen.kt`, `WarmBottomNavBar.kt`, `QuickEntrySheet.kt` defaulting to `UPI` from `Online`), Pure Cash Daily Cashbook (`CashbookScreen.kt`), Drawer Adjustments cleanup (`ReconcileSheet.kt`), and Statements + PDF pouch integration (`StatementsScreen.kt`, `StatementPdfExporter.kt`).
- **Android Persistence & Sync:** Added Room v3 (`PouchSettlementEntity`, `pouchDailyTarget`, `pouchStartDate`, `pouchSaved`, non-destructive `MIGRATION_2_3`) and bidirectional sync (`SyncModels.kt`, `SyncMergeEngine.kt`) for `upsert_pouch_settlement`, `delete_pouch_settlement`, and pouch settings.
- **Verified:** `./gradlew testDebugUnitTest assembleDebug` (`21/21` unit tests passed, `app-debug.apk` built) and live visual verification on `medium_phone` emulator (`emulator-5554`).

## Current State & Important Notes
- **Branches:** Both Web (`rashmi-products`) and Android (`rashmi-products-android`) are committed on `feature/rent-labour-pouch`; `main` is untouched in both repos.
- **Supabase Migration Pending:** Live Supabase DB has **not** had the additive SQL from [schema.sql](file:///Users/yashsawant/Documents/Projects/rashmi-products/supabase/schema.sql) (`pouch_saved`, `pouch_daily_target`, `pouch_start_date`, `pouch_settlements`) run yet.
- **Production Baseline (`main`):** Deployed at `https://rashmi-products.vercel.app` + prior Android `app-debug.apk` (`7379698`) synced via Shared Business PIN & Supabase.

## Locked Decisions (Do Not Override in New Sessions)
- **Visual System:** Warm Paper & Ink (`#F7F6F2` / `#FFFFFF` / `#1C1B18` / `#116B48` / `#B45309` / `#BE3455`, zero purple, English-primary chrome) across Web and Android.
- **Cashbook vs Online / UPI Split:** `Daily Cashbook` (`Alt+1`) tracks strictly physical Cash (`रोख जमा | रोख खर्च`) with Pure Cash `Today's net`; `Online / UPI` (`Alt+2`, `जि पे जमा | जि पे खर्च`) tracks all GPay/bank entries separately; `Monthly Statements` (`Alt+4`) combines both for total business P&L; default `cashBoxMode` is `"monthly-reset"`.
- **Sync & Auth:** Row-level Supabase sync (`SUPABASE_SERVICE_ROLE_KEY` server-only) + Shared Business PIN (`APP_PIN` + `SESSION_SECRET`) via `/api/auth/pin`, `/api/sync/pull`, `/api/sync/push`; never full-JSON overwrite; repo git `user.email` must match `yash.sawant207@gmail.com` for Vercel builds.
- **Devices & Boundaries:** Web on iPhone/Mac; native Android for Mother; **no Android `NotificationListenerService` GPay scraping**; multi-branch `भिडे` dispatch matrix deferred to Phase 2.
- **Rent & Labour Pouch (Locked):** Active from `2026-12-01` (November untouched), `₹3,000/day` every calendar day, **100% Automatic Cash-Only Sweep** (`min(Due Today, max(0, Available Physical Cash))` — strictly physical Cash, excluding GPay/UPI, never negative closing cash, **no per-day Edit button**, progress bar shows `savedThroughDate`), `Today's net` deducts `₹3,000/day` on active days, Monthly Statements deduct accrued reserve while unsettled and replace with actual Rent + Labour on settlement (leftover defaults to Owner Profit; zero double-counting). Nightly Cash Count UI removed; rare Drawer Adjustments tucked under `Opening cash` / `Adjust`.

## Exact Next Step (Next Session)
1. Run the additive SQL from [schema.sql](file:///Users/yashsawant/Documents/Projects/rashmi-products/supabase/schema.sql) (`pouch_settlements`, `pouch_saved`, `pouch_daily_target`, `pouch_start_date`) in Supabase SQL Editor.
2. Merge `feature/rent-labour-pouch` into `main` and push `rashmi-products` to GitHub/Vercel (after user confirmation) so `/api/sync/pull` and `/api/sync/push` are live.
3. Merge `feature/rent-labour-pouch` into `main` in `rashmi-products-android` (after user confirmation) and install the updated `app-debug.apk` on Mother's phone.
