# HANDOVER — Rashmi Products (*Rojmel* Cashbook)

**Purpose:** Keep current product & engineering state visible across sessions and weekly cross-project reviews.

## Done This Session (14 Dec) — Unified Daily Cashbook (Cash + Online/UPI) + Bank/Online register removal
- **Shipped:** `feature/unified-daily-ledger` (`30ba060`) merged to `main` (`15cb7f3`) and pushed to `origin/main`. The Daily Cashbook is now the **single daily ledger for both channels**: composer `Cash | UPI` toggle in a wrapping secondary row (375px-safe), `Show: All | Cash | UPI` filter (rows + headings + footers + mobile tab counts together; resets to `All` on date switch, round-trip-safe via adjust-during-render), UPI badges on rows and group headers, mode-aware headings (`जमा` / `रोख जमा` / `UPI जमा`), paise-safe `Cash ₹x · UPI ₹y` footer breakdowns in `All` mode, and same-party Cash vs UPI **never merging** (new `normalizeLedgerPartyAndMode` `party::mode` key; unnamed rows stay standalone).
- **KPI strip, two layers:** mobile hero `CLOSING CASH` + `CASH FOR BOX` (signed `cashDayNet`) over `INCOME | EXPENSES | DAY NET` with `All cash` / `All UPI` / `Cash ₹x · UPI ₹y` sub-lines; desktop hero carries an in-card `Cash for box` callout + `Total income` / `Total expenses` / `Day net` (`Cash + UPI P&L`). The `Online today` rail and `fixedMode="cash"` are gone; `+ Landmark` chip is hidden on the Cashbook only (`Alt+2` + OnlineEntrySheet stay on Udhari/Statements).
- **Bank/Online register sub-tab DELETED** (redundant after unification): `BankOnlineStatementView.tsx` removed; Print/CSV always available on Statements; DayAuditSheet keeps `Open in Daily Cashbook`; Udhari/UPI toasts now say `Cashbook`. **The print-only `Online / UPI Register` appendix is KEPT** on A4 for All/UPI scope (Cash-scoped print stays cash-only). `LedgerWorkspace`'s generic `fixedMode` API kept (`"upi"` has no consumer now).
- **Process:** 2-model loop — DeepSeek Flash builder → Neon Medium judge ×2 (unified ledger: SHIP, 2 NITs fixed; deletion: FIX FIRST → 1 major stale-toast finding fixed by Hub). `accounting.ts` byte-for-byte untouched; zero schema/Supabase/sync changes.
- **Gates re-verified by Hub on merged `main`:** `tsc`, `lint`, accounting 9/9, udhari 12/12, new `ledger-groups.test.ts` 7/7 (4 adversarial KPI scenarios: mixed day, UPI-only day, float+deposit, same-party split), `build`, visual **11/11** (register baseline deleted; 2 mobile statement baselines regenerated after the pill-pair row removed).

## Current State & Bugs
- **ACTION REQUIRED (carried over from party-channels):** run `supabase/party-channels-migration.sql` in the Supabase SQL Editor if not already done — until then channel overrides persist locally only.
- **Live:** `https://rashmi-products.vercel.app` deploys from `origin/main`. A local `next start` may be running on :3000 for preview.
- **Watch out:** `npm run test:visual` reuses a stale prod server on :3000 and then fails on the PIN gate — free the port first (`lsof -ti :3000 | xargs kill`), and never hand-test with writes (the Playwright spec blocks `/api/sync/push`).
- **Residual (non-blocking):** Cashbook autocomplete dropdown can overlay the Mode/Channel pill row while typing (pre-existing overlay behaviour); mobile `INCOME` sub-line truncates the split at 375px by design; mobile statement baselines were regenerated this session — future diffs on `statement-mobile-*` should mean real UI changes only.
- **Locked (unchanged):** Zoho web visual system/tokens (`DESIGN.md`); Online/UPI is a `mode`, not a tab — now with **no dedicated register view** (reading unified in the Cashbook; paper via the print appendix); continuous cash box; Supabase row sync + shared PIN; CSV export untouched.

## Exact Next Step
1. Verify the Vercel deploy of merged `main` renders the unified Cashbook (`Cash | UPI` toggle, day filter, UPI badges, two-layer KPI strip) and Statements without the Bank/Online pill — desktop + mobile.
2. Android follow-up: the unified Cashbook + register removal is the next web-parity feature for `feature/permanent-record` (still unpushed/uninstalled); web↔Supabase stays compatible meanwhile.
3. Collect field feedback on the two-layer KPI strip — does Mother read `CASH FOR BOX` as the exact pouch delta?
