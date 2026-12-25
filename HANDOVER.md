# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (25 Dec) — Delivery Person Settlement Model (`feature/personal-upi-change-handoff` → `main`)
- **Universal `+ Change given` on Cash Income (Desktop + Mobile PWA):** Supports change given from a delivery person's own pocket in **Cash or UPI** (`changeGiven`, `changeGivenMode`, `changeReimburseMode`) with live `Shop gave ₹X (Bill + Change)` preview and **`From pouch`** *(default: drop full cash, take change back → Pouch `+Bill`, UPI `₹0`)* vs **`Via GPay`** *(drop full cash in pouch → Pouch `+Shop gave`, Business UPI `−Change`, handler owed `GPay back ₹Change`)*.
- **Personal UPI Expenses (`personalUpi`):** Optional `Paid from own UPI (reimburse)` toggle (default **OFF**, clear `ON/OFF` badge) on Desktop, Mobile PWA (`MobileCashbookEntrySheet.tsx`), and `OnlineEntrySheet.tsx` — Mom's business UPI expenses stay out of Handoff while delivery-person UPI expenses show **`GPay back ₹X`** without touching `Closing Cash`.
- **Upgraded `PouchHandoffStrip` (PWA-safe wrapping):** Displays `Collected ₹X · Own change ₹Y (Cash/UPI)`, `Drop ₹X, take ₹Y back`, prominent amber **`GPay back ₹Y`** badges, and `Reimbursed` / `Settled` checklist toggles without text clipping on mobile PWA widths.
- **Accounting, Statements & Backward-Compatible Sync:** Single-source-of-truth `getCashBoxChangeOffset` + `sanitizeEntrySettlementFields` (`src/lib/cash-profiles.ts`), preserving `cashDayNet + upiNet === dayNet` and Cash Bridge reconciliation across `accounting.ts`, `CashMetricStrip.tsx`, and Monthly Statements (`+ Change via GPay`). Added additive migration `supabase/personal-upi-change-migration.sql` (`change_given`, `change_given_mode`, `change_reimburse_mode`, `personal_upi`) with missing-column fallbacks for Android `v1.8`.
- **Verification:** `npx tsc --noEmit`, `npm run lint`, `npm test` (`207/207`), and `npm run build` (`14/14` routes) all green; additive Supabase migration applied and verified.

## Current State & Bugs
- **Live (`main` on Web; Android `v1.8`):** Delivery Person Settlement Model (Web + Supabase), Direct-from-Pouch `By` option (Web), Slice Flow mobile PWA redesign, unified `pkt | pc | kg` + quick weight chips + Shop Rates inline Add Item, CA-safe Verify Pouch cutoff & guardrail, Warm Paper & Obsidian theme + 4-page visual elevation, Public `/landing` showcase, Pre-Orders Command Center, Unified Shop Names, and Daily Packet Dispatch Matrix.
- **Note:** Playwright visual-regression snapshots (`tests/visual/*.png`) are on the prior palette if `npm run test:visual` is run locally — refresh baselines on demand with `--update-snapshots`.
- **Local-only untracked/unstaged files:** Web main checkout has `design/`, `elyx.json`, `src/app/favicon.ico.png`, `package.json`/`package-lock.json` (`node: 26.x`, `@types/node`); Android has `AGENTS.md`, `.githooks/`.

## Exact Next Step
1. Port both the **Direct-from-Pouch `By` option** and the **Delivery Person Settlement Model** (`changeGiven`, `changeGivenMode`, `changeReimburseMode`, `personalUpi` + Handoff UI) to `rashmi-products-android` and ship a new signed APK via `./release-apk.sh`.
2. On Mother's phone, install the latest APK in-app via Cloud Sync → **Check for app update**.
3. Phase 2 backlog: Android 2-tap wholesale shop/expense shortcuts + widget, evening close-day reminder, and `README.md` cleanup.
