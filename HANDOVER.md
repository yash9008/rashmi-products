# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (19 Dec) — Daily Packet Dispatch Matrix (Web/PWA + Android)
- **Pure dispatch engine (`src/lib/dispatch-matrix.ts` + Android `DispatchMatrix.kt`):** Pre-loads wholesale (`Shop`) parties sorted by recent activity with saved per-shop rates (`partyRates`), smart `Cash`/`Udhari` defaults, integer paise & milli-`kg` arithmetic, future-date clamping, missing-rate guards, `alreadyLoggedToday` duplicate-day cue (excluding Udhari payment collections), and `Copy Pack List` kitchen/WhatsApp summary.
- **Responsive UI (`DispatchMatrixSheet.tsx` + Android `DispatchMatrixSheet.kt`):**
  - **Web Desktop:** 7-column sticky-shop matrix (`Shop`, 4 daily products + optional `Extra items`, `Settlement`, `Total`) with inline `Edit rates`, `+ Add shop`, and sticky `Total to Pack` + `Cash / UPI / Udhari` split footer.
  - **Mobile / PWA & Android:** Slim 1-row header (`Dispatch · 19 Dec`, `⋯` actions menu, close), compact borderless-inside shop cards (3 shops visible at once on iPhone 390px) with full-width `Cash | UPI | Udhari` toggle, 2×2 unit-prefixed product inputs with tappable `₹rate`, and compact sticky `PACK` + `Save N Shops` bar.
- **Atomic Save + Undo (`page.tsx` + Android `LedgerViewModel.kt`):** Added `Dispatch` trigger in Daily Cashbook (3-tab nav untouched). Saves standard Cash/UPI `LedgerEntry` rows and Udhari `UdhariOrder` rows in one atomic mutation + sync outbox batch with 1-click Undo — zero database or Room schema changes.
- **Verification:** Web `tsc`, `lint`, `npm test` (`151/151`), `npm run build` green; Android `./gradlew testDebugUnitTest assembleDebug lint` (`155/155`, `0` lint errors) + `./make-apk.sh` refreshed.

## Current State & Bugs
- **Live (Web):** `feature/daily-dispatch-matrix` merged into `main` and pushed to `origin/main` (Vercel auto-deploy).
- **Android (`rashmi-products-android`):** `feature/daily-dispatch-matrix` merged into local `main`; refreshed `RashmiProducts-v1.4-debug.apk` ready at repo root (also includes `feature/cashbook-products` and `feature/statements-readable-redesign`).
- **Action needed (Supabase SQL Editor):** Confirm `supabase/cashbook-products-migration.sql` and `supabase/udhari-kg-delivery-migration.sql` have been executed in Supabase.
- **Local-only untracked/unstaged files:** Web has `design/`, `elyx.json`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Install the refreshed `RashmiProducts-v1.4-debug.apk` on Mother's Android phone and test the new **Dispatch** sheet + readable **Statements** together.
2. Next feature candidates: **Shop × Product Insights** in Monthly Statements, Android **evening close-day reminder** + **signed Release APK**, or **3-tab nav parity** on Android.
