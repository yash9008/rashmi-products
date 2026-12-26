# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (26 Dec) — Customer Gave Change UI Hotfix (`main`)
- **Flipped "Change given" UI to "Customer gave (₹)" (`ChangeGivenCard.tsx`, `change-given.ts`, `MobileCashbookEntrySheet.tsx`, `LedgerWorkspace.tsx`):** Replaced the backwards "Change given from own pocket" input (which required manual subtraction and hid `Paid change by` / `Get back` behind the mobile keyboard) with a single compact `CUSTOMER GAVE (₹)` card showing live `Change ₹X`, 1-tap Indian note round-up chips (`₹300`, `₹500`, etc.), tight horizontal `Paid change by` (now defaulting to **`Cash`** instead of `UPI`, while preserving saved `UPI` on edit) and `Get ₹X back` rows, plus an inline `Pocket of` person picker in Edit mode.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`215/215`, incl. 4 new `change-given.test.ts` cases), and `npm run build` (`14/14` routes) all green; zero schema/sync/accounting changes.

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** Customer Gave Change UI (Web), Pouch Handoff Combined Total + Two-Row Mobile Cards (Web), Delivery Person Settlement Model (Web + Supabase), Direct-from-Pouch `By` option (Web), Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + quick weight chips + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff & guardrail, Warm Paper & Obsidian theme + 4-page visual elevation, Public `/landing` showcase, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Note:** Playwright visual-regression snapshots (`tests/visual/*.png`) are on the prior palette if `npm run test:visual` is run locally — refresh baselines on demand with `--update-snapshots`.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Port the **Direct-from-Pouch `By` option**, **Delivery Person Settlement Model** (`changeGiven`, `changeGivenMode`, `changeReimburseMode`, `personalUpi` + Handoff UI & combined total), and the new **`Customer gave (₹)` change UI** (`Cash` default, quick round-up chips, inline `Pocket of` picker) to `rashmi-products-android` and ship a new signed APK via `./release-apk.sh`.
2. On Mother's phone, install the latest APK in-app via Cloud Sync → **Check for app update**.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
4. **Watch item (review at month-end):** Multi-source single-vendor expense split (first seen 26 Dec: `Samartha` ₹3,294 paid via 3 rows — Cash Rashmi ₹1,500, Cash Yash ₹500, Own UPI Yash ₹1,294). Accounting is exact; if it recurs frequently, add a UI-only `Split` helper in the Expense composer (writes standard rows, zero schema/sync change).
