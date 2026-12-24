# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (24 Dec) — Direct-from-Pouch `By` Picker Option (`feature/pouch-direct-by` → `main`)
- **`Pouch` (Direct from Box) attribution option:** Added **`Pouch (Paid from box)`** / **`Pouch (Direct to box)`** (*Skips pocket handoff*) to `ByProfilePill` (`Profiles.tsx`) for Cash entries across mobile (`MobileCashbookEntrySheet.tsx`) and desktop/edit (`LedgerWorkspace.tsx`), while keeping `Unassigned` for UPI (`OnlineEntrySheet.tsx`).
- **Fixed `null` fallback bug:** Added `resolveEffectiveHandledBy` and `getUnassignedHandledByCopy` in `src/lib/cash-profiles.ts`, switched composer state from `null` to `undefined` for "follow active profile", and fixed `src/app/page.tsx` (`handleAddEntry` / `handleAddOnlineEntry` / `handleUpdateEntry`) so explicit `null` saves `handled_by = null` instead of snapping back to the active profile.
- **Zero schema/sync/accounting changes:** `Closing Cash in Box` still deducts/adds direct-pouch cash 1-to-1, while `Pouch Handoff` skips untagged (`handled_by = null`) rows — 100% backward-compatible with Supabase and Android `v1.8`.
- **Verification:** Added 5 unit & adversarial tests in `src/lib/cash-profiles.test.ts` (including the ₹6,000 direct-from-pouch scenario, mixed pocket + pouch math, and edit-to-Pouch sync round-trip). `tsc`, `lint`, `npm test` (`185/185`), and `npm run build` (`14/14` routes) all green.

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** Direct-from-Pouch `By` option (Web), Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + quick weight chips + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff & guardrail, Warm Paper & Obsidian theme + 4-page visual elevation, Public `/landing` showcase, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Note:** Playwright visual-regression snapshots (`tests/visual/*.png`) are on the prior palette if `npm run test:visual` is run locally — refresh baselines on demand with `--update-snapshots`.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Port the Direct-from-Pouch `By` option (and any recent Web parity items) to `rashmi-products-android` and ship a new signed APK via `./release-apk.sh`.
2. On Mother's phone, install the latest APK in-app via Cloud Sync → **Check for app update**.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
