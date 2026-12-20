# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (20 Dec) — Shop Name Unification + Android `v1.6` Items-First Release (`feature/unify-shop-names` → `main`)
- **Live Supabase shop merge:** Merged `दादा` → `Hanuman Corner` (22 rows, ₹22,085), `Anand Sweets (आनंद)` → `Anand Sweets` (49 rows, ₹66,522 + merged rate card), and `Suruchi Sweets (सुरुची)` → `Suruchi Sweets` (24 rows, ₹15,790 + rate card); cleaned `known_income_parties` / `party_channels` and stamped `updated_at` for delta sync.
- **Default shop alignment (Web & Android):** Unified `DEFAULT_INCOME_PARTIES` in `src/lib/storage.ts` and `StoreDefaults.kt` to `Anand Sweets`, `Suruchi Sweets`, `Hanuman Corner`, `Counter`, `समर्थ`.
- **Android `v1.6` (`versionCode = 7`) Items-First Income Entry:** Rebuilt `QuickEntrySheet.kt` + `SaleItemsStrip.kt` + `QuickEntryHelpers.kt` to Party → Products (open by default, mandatory on new Income entries, 1-tap `Repeat last` with current saved rates, first-qty auto-focus) → compact live `₹` total; Expense stays Amount-first; legacy ₹-only edits stay unblocked.
- **Earlier today:** Merged `feature/android-auto-updater` (`7e946de` Web, `5bfb637` Android) — `GET /api/android/latest` live on Vercel + signed `v1.5` APK.
- **Verification:** Web `tsc` + `npm test` (`156/156`); Android `170/170` unit tests, `lint` (0 errors), signed `RashmiProducts-v1.6-release.apk` built & uploaded via `./release-apk.sh`.

## Current State & Bugs
- **Live (`main` on both Web & Android):** Includes Shop Name Unification + Android `v1.6` Items-First Income Entry, Signed Release APK + In-App Auto-Updater (`GET /api/android/latest`), and Daily Packet Dispatch Matrix.
- **Local-only untracked/unstaged files:** Web has `design/`, `elyx.json`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. On Mother's Android phone (`v1.5`), open the app (or tap **Check for app update** in Cloud Sync) to install **`v1.6`** in-app and verify the new Party → Products flow + merged shop names.
2. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
