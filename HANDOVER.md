# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (21 Dec) — Festival & Bulk Pre-Order Command Center (Web + Android `v1.8`, `feature/preorder-command-center` → `main`)
- **Web & Android Pre-Order Command Center:** Added dedicated `Pre-Orders` (`आगाऊ ऑर्डर`) 4th tab with 4-card KPI strip (`Total Booked`, `Advance / Collected`, `Balance Due`, `Kitchen Target`), date-filtered **Kitchen Prep Target (`उत्पादन यादी`)** + Marathi copy/share, slot-sorted Delivery & Collection Queue (`Booked → Preparing → Ready`), 1-tap **Deliver** settlement (`Cash | UPI | Udhari`), Marathi WhatsApp receipts, and `PreOrderSheet` drawer with future delivery dates, saved shop rates, and locked-advance editing.
- **Money, Sync & Schema Safety:** Zero changes to `accounting.ts` / `AccountingEngine.kt` — advances & delivery balances flow through standard Cashbook `LedgerEntry` / `UdhariOrder` rows with idempotent double-deliver guards, zero double-counting on 100%-advance orders, and today-clamped ledger dates. Added idempotent Supabase `pre_orders` table (`supabase/pre-orders-migration.sql`, applied live) and Android Room v9→v10 (`MIGRATION_9_10`).
- **Verification:** Web `tsc`, `lint`, `npm test` (`173/173`), `npm run build` green; Android `186/186` unit tests, `lintDebug`, signed `RashmiProducts-v1.8-release.apk` (`versionCode = 9`) uploaded via `./release-apk.sh`.

## Current State & Bugs
- **Live (`main` on both Web & Android):** Festival & Bulk Pre-Order Command Center (`v1.8`), Auto-today date rollover, Verified Pouch Count 10-day checkpoint, Items-First Income entry, Unified Shop Names, Signed Release APK + In-App Auto-Updater, and Daily Packet Dispatch Matrix.
- **Local-only untracked/unstaged files:** Web has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. On Mother's phone, install **`v1.8`** in-app via Cloud Sync → **Check for app update** (includes Pre-Orders + Verified Pouch Count).
2. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
